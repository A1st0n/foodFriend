// The 13 FoodFriend operations: the same SQL as foodfriend_app.py.
// Every value the user types is bound with a ? placeholder, never pasted into SQL.
// This file only describes the operations; the API route (app/api/op/route.js) runs them.

// Inputs: [name, label, type, optional, what it is for]
export const OPS = [
  {
    id: 'search', label: 'Search restaurants', kind: 'SELECT · join + HAVING',
    what: 'Restaurants in a city that serve a cuisine. Joins Restaurant, Serves and Cuisine.',
    inputs: [['city', 'City', 'text', true, 'e.g. Los Angeles. Blank = every city.'],
             ['cuisine', 'Cuisine', 'text', true, 'e.g. Mexican. Blank = every cuisine.']],
    sql: `SELECT r.restaurant_id AS id, r.name, r.city, group_concat(c.name, ', ') AS cuisines, r.phone
          FROM Restaurant r
          JOIN Serves s  ON s.restaurant_id = r.restaurant_id
          JOIN Cuisine c ON c.cuisine_id = s.cuisine_id
          WHERE (?1 IS NULL OR r.city = ?1 COLLATE NOCASE)
          GROUP BY r.restaurant_id
          HAVING ?2 IS NULL OR sum(c.name = ?2 COLLATE NOCASE) > 0
          ORDER BY r.city, r.name`,
    args: (v) => [v.city, v.cuisine],
  },
  {
    id: 'pins', label: 'Map pins', kind: 'SELECT · view',
    what: 'Restaurants that have coordinates, from the MapPins view, most mentioned first.',
    inputs: [['city', 'City', 'text', true, 'Blank = every city.']],
    sql: `SELECT name, city, cuisines, times_mentioned, latitude, longitude
          FROM MapPins
          WHERE ?1 IS NULL OR city = ?1 COLLATE NOCASE
          ORDER BY times_mentioned DESC, name`,
    args: (v) => [v.city],
  },
  {
    id: 'trending', label: 'Trending restaurants', kind: 'SELECT · aggregate',
    what: 'Most mentioned restaurants. Counts mentions and distinct creators over Mentions, Transcript, Video and Restaurant.',
    inputs: [['n', 'How many', 'int', false, 'Number of rows to show, e.g. 5.']],
    sql: `SELECT r.name, r.city, count(*) AS mentions,
                 count(DISTINCT v.creator_id) AS creators,
                 round(avg(m.confidence), 2) AS avg_confidence
          FROM Mentions m
          JOIN Restaurant r ON r.restaurant_id = m.restaurant_id
          JOIN Transcript t ON t.transcript_id = m.transcript_id
          JOIN Video v      ON v.video_id = t.video_id
          GROUP BY r.restaurant_id
          ORDER BY mentions DESC, avg_confidence DESC
          LIMIT ?1`,
    args: (v) => [v.n],
  },
  {
    id: 'saved', label: 'Saved list', kind: 'SELECT · join + subquery',
    what: 'One user\'s saved restaurants, with the creators who recommended each one.',
    inputs: [['username', 'Username', 'text', false, 'e.g. alston, eduardo, lurker.']],
    sql: `SELECT r.restaurant_id AS id, r.name, r.city, sr.note, sr.saved_at,
                 (SELECT group_concat(DISTINCT cr.handle)
                  FROM Mentions m
                  JOIN Transcript t ON t.transcript_id = m.transcript_id
                  JOIN Video v      ON v.video_id = t.video_id
                  JOIN Creator cr   ON cr.creator_id = v.creator_id
                  WHERE m.restaurant_id = r.restaurant_id) AS recommended_by
          FROM SavedRestaurant sr
          JOIN Restaurant r ON r.restaurant_id = sr.restaurant_id
          JOIN User u       ON u.user_id = sr.user_id
          WHERE u.username = ?1
          ORDER BY sr.saved_at DESC`,
    args: (v) => [v.username],
  },
  {
    id: 'leaderboard', label: 'Creator leaderboard', kind: 'SELECT · RANK() window',
    what: 'Ranks creators by how many different restaurants they recommended.',
    inputs: [['city', 'City', 'text', true, 'Only count restaurants in this city. Blank = all.']],
    sql: `SELECT RANK() OVER (ORDER BY count(DISTINCT m.restaurant_id) DESC) AS rank,
                 cr.handle, count(DISTINCT m.restaurant_id) AS restaurants,
                 count(DISTINCT v.video_id) AS videos,
                 (SELECT count(*) FROM Follows f WHERE f.creator_id = cr.creator_id) AS followers
          FROM Creator cr
          JOIN Video v      ON v.creator_id = cr.creator_id
          JOIN Transcript t ON t.video_id = v.video_id
          JOIN Mentions m   ON m.transcript_id = t.transcript_id
          JOIN Restaurant r ON r.restaurant_id = m.restaurant_id
          WHERE ?1 IS NULL OR r.city = ?1 COLLATE NOCASE
          GROUP BY cr.creator_id
          ORDER BY rank, cr.handle`,
    args: (v) => [v.city],
  },
  {
    id: 'recommend', label: 'Recommended for you', kind: 'SELECT · CTE + NOT EXISTS + DENSE_RANK()',
    what: 'Restaurants mentioned by creators the user follows that the user has not saved yet, ranked by how many of those creators mentioned each one.',
    inputs: [['username', 'Username', 'text', false, 'e.g. alston. A user who follows nobody gets no results.']],
    sql: `WITH me AS (
            SELECT user_id FROM User WHERE username = ?1
          ),
          followed AS (
            SELECT f.creator_id FROM Follows f JOIN me ON me.user_id = f.user_id
          ),
          recs AS (
            SELECT m.restaurant_id,
                   count(DISTINCT v.creator_id) AS followed_creators,
                   count(*) AS mentions,
                   max(m.confidence) AS best_confidence
            FROM Mentions m
            JOIN Transcript t ON t.transcript_id = m.transcript_id
            JOIN Video v      ON v.video_id = t.video_id
            WHERE v.creator_id IN (SELECT creator_id FROM followed)
            GROUP BY m.restaurant_id
          )
          SELECT DENSE_RANK() OVER (ORDER BY recs.followed_creators DESC, recs.mentions DESC) AS rank,
                 r.restaurant_id AS id, r.name, r.city,
                 (SELECT group_concat(c.name, ', ') FROM Serves s JOIN Cuisine c ON c.cuisine_id = s.cuisine_id
                  WHERE s.restaurant_id = r.restaurant_id) AS cuisines,
                 recs.followed_creators, recs.mentions, recs.best_confidence
          FROM recs
          JOIN Restaurant r ON r.restaurant_id = recs.restaurant_id
          WHERE NOT EXISTS (SELECT 1 FROM SavedRestaurant sr, me
                            WHERE sr.user_id = me.user_id AND sr.restaurant_id = r.restaurant_id)
          ORDER BY rank, r.name`,
    args: (v) => [v.username],
  },
  {
    id: 'cities', label: 'City summary', kind: 'SELECT · 3 CTEs + RANK() per city',
    what: 'One row per city: restaurants, total mentions, restaurants never mentioned, and the top cuisine and top creator in that city (ties shown together).',
    inputs: [['min', 'Minimum mentions', 'int', true, 'Hide cities with fewer mentions. Blank = show all.']],
    sql: `WITH per_restaurant AS (
            SELECT r.city, r.restaurant_id, count(m.transcript_id) AS mentions
            FROM Restaurant r
            LEFT JOIN Mentions m ON m.restaurant_id = r.restaurant_id
            GROUP BY r.restaurant_id
          ),
          cuisine_rank AS (
            SELECT r.city, c.name,
                   RANK() OVER (PARTITION BY r.city ORDER BY count(*) DESC) AS rk
            FROM Restaurant r
            JOIN Serves s  ON s.restaurant_id = r.restaurant_id
            JOIN Cuisine c ON c.cuisine_id = s.cuisine_id
            GROUP BY r.city, c.cuisine_id
          ),
          creator_rank AS (
            SELECT r.city, cr.handle,
                   RANK() OVER (PARTITION BY r.city ORDER BY count(*) DESC) AS rk
            FROM Mentions m
            JOIN Transcript t ON t.transcript_id = m.transcript_id
            JOIN Video v      ON v.video_id = t.video_id
            JOIN Creator cr   ON cr.creator_id = v.creator_id
            JOIN Restaurant r ON r.restaurant_id = m.restaurant_id
            GROUP BY r.city, cr.creator_id
          )
          SELECT p.city,
                 count(*) AS restaurants,
                 sum(p.mentions) AS mentions,
                 sum(p.mentions = 0) AS never_mentioned,
                 (SELECT group_concat(name, ', ') FROM cuisine_rank cu
                  WHERE cu.city = p.city AND cu.rk = 1) AS top_cuisines,
                 (SELECT group_concat(handle, ', ') FROM creator_rank cr
                  WHERE cr.city = p.city AND cr.rk = 1) AS top_creators
          FROM per_restaurant p
          GROUP BY p.city
          HAVING sum(p.mentions) >= coalesce(?1, 0)
          ORDER BY mentions DESC, p.city`,
    args: (v) => [v.min],
  },
  {
    id: 'submit', label: 'Submit a video', kind: 'INSERT · trigger',
    what: 'Adds the creator (if new), the video and its transcript. The auto_follow_creator trigger makes the user follow the creator.',
    inputs: [['username', 'Your username', 'text', false, 'Who is submitting.'],
             ['url', 'TikTok URL', 'text', false, 'Must be new: each link is stored once.'],
             ['handle', 'Creator handle', 'text', false, 'e.g. @noodlequest. New handles are added.'],
             ['text', 'Transcript', 'text', false, 'What the creator says in the video.']],
  },
  {
    id: 'mention', label: 'Tag a mention', kind: 'INSERT',
    what: 'Records that a transcript mentions a restaurant. Foreign keys and the 0 to 1 confidence check are enforced.',
    inputs: [['transcript_id', 'Transcript id', 'int', false, 'Shown after Submit a video.'],
             ['restaurant_id', 'Restaurant id', 'int', false, 'From Search restaurants.'],
             ['snippet', 'Snippet', 'text', false, 'The words that name the restaurant.'],
             ['confidence', 'Confidence', 'real', false, 'Between 0 and 1.']],
    sql: `INSERT INTO Mentions(transcript_id, restaurant_id, snippet, confidence) VALUES (?1, ?2, ?3, ?4)`,
    args: (v) => [v.transcript_id, v.restaurant_id, v.snippet, v.confidence],
  },
  {
    id: 'save', label: 'Save / edit note', kind: 'INSERT … ON CONFLICT UPDATE',
    what: 'Saves a restaurant to a user\'s list. If it is already saved, the note is updated instead.',
    inputs: [['username', 'Username', 'text', false, ''],
             ['restaurant_id', 'Restaurant id', 'int', false, ''],
             ['note', 'Note', 'text', true, 'Optional.']],
    sql: `INSERT INTO SavedRestaurant(user_id, restaurant_id, note)
          SELECT user_id, ?2, ?3 FROM User WHERE username = ?1
          ON CONFLICT(user_id, restaurant_id) DO UPDATE SET note = excluded.note`,
    args: (v) => [v.username, v.restaurant_id, v.note],
  },
  {
    id: 'update', label: 'Update restaurant', kind: 'UPDATE',
    what: 'Changes a restaurant\'s phone and/or coordinates. Blank fields keep their current value.',
    inputs: [['restaurant_id', 'Restaurant id', 'int', false, ''],
             ['phone', 'Phone', 'text', true, ''],
             ['latitude', 'Latitude', 'real', true, '-90 to 90.'],
             ['longitude', 'Longitude', 'real', true, '-180 to 180.']],
    sql: `UPDATE Restaurant
          SET phone = coalesce(?2, phone), latitude = coalesce(?3, latitude), longitude = coalesce(?4, longitude)
          WHERE restaurant_id = ?1`,
    args: (v) => [v.restaurant_id, v.phone, v.latitude, v.longitude],
  },
  {
    id: 'unsave', label: 'Remove from list', kind: 'DELETE',
    what: 'Removes a restaurant from a user\'s saved list.',
    inputs: [['username', 'Username', 'text', false, ''],
             ['restaurant_id', 'Restaurant id', 'int', false, '']],
    sql: `DELETE FROM SavedRestaurant
          WHERE user_id = (SELECT user_id FROM User WHERE username = ?1) AND restaurant_id = ?2`,
    args: (v) => [v.username, v.restaurant_id],
  },
  {
    id: 'delete', label: 'Delete a video', kind: 'DELETE · cascade',
    what: 'Deletes a video. ON DELETE CASCADE also removes its transcript and that transcript\'s mentions.',
    inputs: [['video_id', 'Video id', 'int', false, '']],
    sql: `DELETE FROM Video WHERE video_id = ?1`,
    args: (v) => [v.video_id],
  },
];

// Turn the form's strings into typed values; throws on bad input.
export function parse(op, raw) {
  const v = {};
  for (const [name, label, type, optional] of op.inputs) {
    const s = String(raw[name] ?? '').trim();
    if (!s) {
      if (!optional) throw new Error(`${label} is required.`);
      v[name] = null;
      continue;
    }
    if (type === 'int') {
      if (!/^-?\d+$/.test(s)) throw new Error(`${label} must be a whole number.`);
      v[name] = Number(s);
    } else if (type === 'real') {
      const n = Number(s);
      if (Number.isNaN(n)) throw new Error(`${label} must be a number.`);
      v[name] = n;
    } else v[name] = s;
  }
  return v;
}
