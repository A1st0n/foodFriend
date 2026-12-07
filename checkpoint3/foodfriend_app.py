#!/usr/bin/env python3
"""FoodFriend: interactive command-line app for CSE 111 Checkpoint 3.

Every database operation is hidden behind a numbered menu. The user picks an
option, types the inputs it asks for, and the app runs a parameterized SQL
statement (sqlite3 '?' placeholders, never string formatting) against
Checkpoint3-dbase.sqlite3 and prints the result as a table.

Run:  python3 foodfriend_app.py [path/to/database]
"""
import os
import sqlite3
import sys

DEFAULT_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Checkpoint3-dbase.sqlite3")


# --------------------------------------------------------------------------
# Database connection and output helpers
# --------------------------------------------------------------------------
def connect(path):
    """Open the database with foreign keys enforced (SQLite has them off by default)."""
    if not os.path.exists(path):
        sys.exit(f"Database not found: {path}")
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def show(cur):
    """Print the rows of an executed SELECT as an aligned text table."""
    rows = cur.fetchall()
    if not rows:
        print("  (no results)")
        return
    headers = [d[0] for d in cur.description]
    cells = [["" if v is None else str(v) for v in r] for r in rows]
    widths = [max(len(h), *(len(r[i]) for r in cells)) for i, h in enumerate(headers)]
    line = lambda vals: "  " + " | ".join(v.ljust(w) for v, w in zip(vals, widths))
    print(line(headers))
    print("  " + "-+-".join("-" * w for w in widths))
    for r in cells:
        print(line(r))
    print(f"  ({len(rows)} row{'s' if len(rows) != 1 else ''})")


def ask(prompt, cast=str, optional=False):
    """Read one input. Re-asks until it parses; blank returns None when optional."""
    while True:
        raw = input(f"  {prompt}{' (blank to skip)' if optional else ''}: ").strip()
        if not raw:
            if optional:
                return None
            print("  Please enter a value.")
            continue
        try:
            return cast(raw)
        except ValueError:
            print(f"  '{raw}' is not a valid {cast.__name__}.")


def user_id_for(conn, username):
    """Look up a user by username; None if there is no such user."""
    row = conn.execute("SELECT user_id FROM User WHERE username = ?", (username,)).fetchone()
    return row[0] if row else None


def confidence(text):
    """Parse a mention confidence and keep it in the 0..1 range the schema checks."""
    v = float(text)
    if not 0 <= v <= 1:
        raise ValueError
    return v


# --------------------------------------------------------------------------
# Retrieval operations (SELECT)
# --------------------------------------------------------------------------
def search_restaurants(conn):
    """1. Find restaurants by city and/or cuisine (join Restaurant-Serves-Cuisine)."""
    city = ask("City", optional=True)
    cuisine = ask("Cuisine", optional=True)
    show(conn.execute("""
        SELECT r.restaurant_id AS id, r.name, r.city, group_concat(c.name, ', ') AS cuisines, r.phone
        FROM Restaurant r
        JOIN Serves s  ON s.restaurant_id = r.restaurant_id
        JOIN Cuisine c ON c.cuisine_id = s.cuisine_id
        WHERE (? IS NULL OR r.city = ? COLLATE NOCASE)
        GROUP BY r.restaurant_id
        HAVING ? IS NULL OR sum(c.name = ? COLLATE NOCASE) > 0
        ORDER BY r.city, r.name""", (city, city, cuisine, cuisine)))


def map_pins(conn):
    """2. Map pins for a city from the MapPins view, most mentioned first."""
    city = ask("City", optional=True)
    show(conn.execute("""
        SELECT name, city, cuisines, times_mentioned, latitude, longitude
        FROM MapPins
        WHERE ? IS NULL OR city = ? COLLATE NOCASE
        ORDER BY times_mentioned DESC, name""", (city, city)))


def trending(conn):
    """3. Top N restaurants by number of TikTok mentions (aggregate)."""
    n = ask("How many", int)
    show(conn.execute("""
        SELECT r.name, r.city, count(*) AS mentions,
               count(DISTINCT v.creator_id) AS creators,
               round(avg(m.confidence), 2) AS avg_confidence
        FROM Mentions m
        JOIN Restaurant r ON r.restaurant_id = m.restaurant_id
        JOIN Transcript t ON t.transcript_id = m.transcript_id
        JOIN Video v      ON v.video_id = t.video_id
        GROUP BY r.restaurant_id
        ORDER BY mentions DESC, avg_confidence DESC
        LIMIT ?""", (n,)))


def my_list(conn):
    """4. A user's saved restaurants, with who recommended each one."""
    uid = user_id_for(conn, ask("Username"))
    if uid is None:
        print("  No such user.")
        return
    show(conn.execute("""
        SELECT r.restaurant_id AS id, r.name, r.city, sr.note, sr.saved_at,
               (SELECT group_concat(DISTINCT cr.handle)
                FROM Mentions m
                JOIN Transcript t ON t.transcript_id = m.transcript_id
                JOIN Video v      ON v.video_id = t.video_id
                JOIN Creator cr   ON cr.creator_id = v.creator_id
                WHERE m.restaurant_id = r.restaurant_id) AS recommended_by
        FROM SavedRestaurant sr
        JOIN Restaurant r ON r.restaurant_id = sr.restaurant_id
        WHERE sr.user_id = ?
        ORDER BY sr.saved_at DESC""", (uid,)))


def creator_leaderboard(conn):
    """5. Rank creators by restaurants recommended (window function RANK)."""
    city = ask("City", optional=True)
    show(conn.execute("""
        SELECT RANK() OVER (ORDER BY count(DISTINCT m.restaurant_id) DESC) AS rank,
               cr.handle, count(DISTINCT m.restaurant_id) AS restaurants,
               count(DISTINCT v.video_id) AS videos,
               (SELECT count(*) FROM Follows f WHERE f.creator_id = cr.creator_id) AS followers
        FROM Creator cr
        JOIN Video v      ON v.creator_id = cr.creator_id
        JOIN Transcript t ON t.video_id = v.video_id
        JOIN Mentions m   ON m.transcript_id = t.transcript_id
        JOIN Restaurant r ON r.restaurant_id = m.restaurant_id
        WHERE ? IS NULL OR r.city = ? COLLATE NOCASE
        GROUP BY cr.creator_id
        ORDER BY rank, cr.handle""", (city, city)))


# --------------------------------------------------------------------------
# Menu
# --------------------------------------------------------------------------
MENU = [
    ("Search restaurants by city / cuisine", search_restaurants),
    ("Map pins for a city", map_pins),
    ("Trending restaurants (top N)", trending),
    ("My saved list", my_list),
    ("Creator leaderboard", creator_leaderboard),
]


def main():
    conn = connect(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_DB)
    while True:
        print("\n=== FoodFriend ===")
        for i, (label, _) in enumerate(MENU, 1):
            print(f"  {i:2}. {label}")
        print("   0. Quit")
        choice = input("Choose: ").strip()
        if choice == "0":
            break
        if not choice.isdigit() or not 1 <= int(choice) <= len(MENU):
            print("  Pick a number from the menu.")
            continue
        try:
            MENU[int(choice) - 1][1](conn)
        except sqlite3.IntegrityError as e:
            print(f"  Not saved: {e}")  # UNIQUE / FOREIGN KEY / CHECK violation, already rolled back
    conn.close()


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print()
