-- ============================================================================
-- CSE 111 Fall 2026: Project Checkpoint 3 Script
-- Project Title: FoodFriend: Turning TikTok Recommendations into a Restaurant Map
-- Team Members: Alston Bravo, Eduardo Sanchez
-- File: Checkpoint3-script.sql
-- ============================================================================
-- CHANGES SINCE CHECKPOINT 2
-- 1. No tables or columns changed.
-- 2. The MapPins view (CP2 Statement 29) and the auto_follow_creator trigger
--    (CP2 Statement 31) are now stored in the database so the application can
--    use them. CP2 created them inside the script run only.
-- 3. Added index idx_mentions_restaurant to speed up the mention counts the
--    app runs on every map and leaderboard screen.
--
-- Build the Checkpoint 3 database:
--   sqlite3 Checkpoint3-dbase.sqlite3 < ../checkpoint2/schema.sql
--   sqlite3 Checkpoint3-dbase.sqlite3 < ../checkpoint2/seed.sql
--   sqlite3 Checkpoint3-dbase.sqlite3 < Checkpoint3-script.sql
-- ============================================================================

create view if not exists MapPins as
select r.restaurant_id, r.name, r.city, r.latitude, r.longitude,
  (select group_concat(c.name, ', ') from Serves s, Cuisine c
     where s.cuisine_id = c.cuisine_id and s.restaurant_id = r.restaurant_id) as cuisines,
  (select count(*) from Mentions m where m.restaurant_id = r.restaurant_id) as times_mentioned
from Restaurant r
where r.latitude is not null and r.longitude is not null;

-- When a user submits a video they automatically follow its creator.
create trigger if not exists auto_follow_creator
after insert on Video
for each row
begin
    insert or ignore into Follows(user_id, creator_id, followed_at)
    values (NEW.submitted_by, NEW.creator_id, NEW.submitted_at);
end;

create index if not exists idx_mentions_restaurant on Mentions(restaurant_id);
