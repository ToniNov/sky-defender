-- Испытание дня (игра с версии 0.7): у всех в один день одни и те же волны, своя таблица на каждый день.
-- Партия испытания помечается днём (UTC, по часам сервера) при старте — результат идёт в таблицу того дня,
-- даже если партия закончилась после полуночи.
ALTER TABLE runs ADD COLUMN daily TEXT;

CREATE TABLE daily_scores (
  day TEXT NOT NULL,            -- '2026-12-22', UTC
  player_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,       -- лучший результат игрока в испытании этого дня
  updated_at INTEGER NOT NULL,  -- когда поставлен лучший результат: при равных очках выше тот, кто раньше
  PRIMARY KEY (day, player_id)
);
CREATE INDEX daily_scores_by_day ON daily_scores (day, score DESC);
