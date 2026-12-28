import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackRun } from '../analytics';
import { startRun, submitScore } from '../api';
import { challengeDay } from '../challenge';
import { unlockAudio } from '../audio';
import { DEFAULT_WEAPON, type QuestKind, type Weapon } from '../game/balance';
import type { Phase } from '../game/Game';
import type { WorldEvents } from '../game/World';
import { applyRun, copyRunStats, countKill, emptyRunStats, questComplete, type Quest, type RunStats } from '../quests';
import { haptic } from '../telegram';
import type { ProgressStore } from './types';

const QUEST_TOAST_MS = 2600;

/**
 * Партия: события мира → HUD, статистика для заданий и монет, зачисление в сохранение, отправка очков.
 * Единственное место, которое принимает WorldEvents.
 */
export function useRun(store: ProgressStore, phase: Phase, setPhase: (phase: Phase) => void) {
  const [session, setSession] = useState(0);
  const [ready, setReady] = useState(false); // сцена с Pixi загружена — можно взлетать
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [weapon, setWeapon] = useState<Weapon>({ kind: DEFAULT_WEAPON, level: 1 });
  const [combo, setCombo] = useState(1);
  const [coins, setCoins] = useState(0);
  const [newRecord, setNewRecord] = useState(false);
  const [rank, setRank] = useState<number | null>(null); // место в таблице лидеров после партии
  const [daily, setDaily] = useState<string | null>(null); // день испытания, если эта партия — испытание дня
  const [dailyRank, setDailyRank] = useState<number | null>(null); // место в таблице испытания после партии
  const [questToast, setQuestToast] = useState<Quest | null>(null);
  const runRef = useRef<RunStats>(emptyRunStats()); // статистика партии для заданий и монет
  const bankedRef = useRef<RunStats>(emptyRunStats()); // она же на момент прошлого зачисления в прогресс
  const toastedRef = useRef(new Set<QuestKind>()); // о каких заданиях уже сказали в этой партии
  const phaseRef = useRef(phase); // прошлая фаза: отличить выход с паузы от выхода с экрана итогов
  const submitRef = useRef(0); // номер отправки рекорда: ответ на старую не должен попасть в новую партию

  /** Зачислить монеты, задания и рекорд партии в сохранение. Можно звать сколько угодно раз — ничего не задвоится. */
  const bank = useCallback(
    (finalScore = 0) => {
      const p = store.get();
      const run = runRef.current;
      const earned = run.coins - bankedRef.current.coins;
      const quests = applyRun(p.quests, run, bankedRef.current);
      bankedRef.current = copyRunStats(run);
      if (earned <= 0 && finalScore <= p.best && JSON.stringify(quests) === JSON.stringify(p.quests)) return;
      store.commit({ best: Math.max(p.best, finalScore), coins: p.coins + earned, quests });
    },
    [store],
  );

  /** Сказать в бою, что задание выполнено (награду забирают в меню). */
  const checkQuests = useCallback(() => {
    const saved = store.get().quests;
    const live = applyRun(saved, runRef.current, bankedRef.current);
    const q = live.active.find((a) => questComplete(a) && !toastedRef.current.has(a.kind));
    if (!q) return;
    toastedRef.current.add(q.kind);
    const already = saved.active.find((a) => a.kind === q.kind);
    if (already && questComplete(already)) return; // было выполнено ещё до партии
    setQuestToast(q);
    haptic.notify('success');
  }, [store]);

  useEffect(() => {
    if (!questToast) return;
    const timer = setTimeout(() => setQuestToast(null), QUEST_TOAST_MS);
    return () => clearTimeout(timer);
  }, [questToast]);

  // На паузе монеты сохраняем сразу: игру могут закрыть, не доиграв.
  // Вышел с паузы в меню — партия кончилась: её очки идут в рекорд и в таблицу, как после гибели
  useEffect(() => {
    const quit = phaseRef.current === 'paused' && phase === 'menu';
    phaseRef.current = phase;
    if (phase !== 'paused' && phase !== 'menu') return;
    const final = quit ? runRef.current.score : 0;
    bank(final);
    if (final > 0) void submitScore(final);
  }, [phase, bank]);

  /**
   * Новая партия: сбросить статистику, пересоздать мир, сказать серверу, что начали. Фазу меняет вызывающий.
   * challenge — испытание дня: одинаковые для всех волны и снаряжение, своя таблица на сервере.
   */
  const start = useCallback((challenge = false) => {
    setNewRecord(false);
    setRank(null);
    setDailyRank(null);
    setDaily(challenge ? challengeDay() : null);
    submitRef.current++;
    runRef.current = emptyRunStats();
    bankedRef.current = emptyRunStats();
    toastedRef.current.clear();
    setQuestToast(null);
    setSession((s) => s + 1);
    startRun(challenge);
    haptic.impact('medium');
    unlockAudio();
  }, []);

  // События из игрового мира → состояние React (HUD) + вибрация
  const events = useMemo<WorldEvents>(
    () => ({
      score: (n) => {
        setScore(n);
        runRef.current.score = n;
        checkQuests();
      },
      lives: setLives,
      weapon: setWeapon,
      combo: (m) => {
        setCombo(m);
        runRef.current.combo = Math.max(runRef.current.combo, m);
        checkQuests();
      },
      hit: () => haptic.impact('heavy'),
      kill: (kind, by) => {
        haptic.impact(kind === 'mother' ? 'heavy' : 'light');
        countKill(runRef.current, kind, by);
        checkQuests();
      },
      bossDown: (flawless) => {
        if (flawless) runRef.current.flawlessBosses++;
        checkQuests();
      },
      powerUp: () => {
        haptic.notify('success');
        runRef.current.powerUps++;
        checkQuests();
      },
      coins: (n) => {
        setCoins(n);
        runRef.current.coins = n;
        checkQuests();
      },
      wave: (n) => {
        runRef.current.wave = n;
        checkQuests();
      },
      gameOver: (final, death) => {
        const record = final > store.get().best;
        bank(final);
        trackRun(final, runRef.current.wave, death);
        setNewRecord(record);
        // Шлём очки партии: сервер проверяет, можно ли их набрать за время с начала партии
        const id = ++submitRef.current;
        submitScore(final).then((r) => {
          if (!r || id !== submitRef.current) return;
          setRank(r.rank);
          setDailyRank(r.daily?.rank ?? null);
        });
        setPhase('over');
        haptic.notify(record ? 'success' : 'error');
      },
      ready: () => setReady(true),
    }),
    [bank, checkQuests, store, setPhase],
  );

  return { session, ready, events, start, daily, score, lives, weapon, combo, coins, newRecord, rank, dailyRank, questToast };
}
