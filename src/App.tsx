import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { apiEnabled, canSubmit } from './api';
import { challengeLoadout } from './challenge';
import type { Phase } from './game/Game';
import type { Overlay } from './hooks/types';
import { useAppShell } from './hooks/useAppShell';
import { useProgress } from './hooks/useProgress';
import { useRun } from './hooks/useRun';
import { useSettings } from './hooks/useSettings';
import { useSocial } from './hooks/useSocial';
import { useTutorial } from './hooks/useTutorial';
import { AboutScreen } from './screens/AboutScreen';
import { DailyScreen } from './screens/DailyScreen';
import { FriendsScreen } from './screens/FriendsScreen';
import { HangarScreen } from './screens/HangarScreen';
import { Hud } from './screens/Hud';
import { LeadersScreen } from './screens/LeadersScreen';
import { MenuScreen } from './screens/MenuScreen';
import { OverScreen } from './screens/OverScreen';
import { PauseScreen } from './screens/PauseScreen';
import { QuestsScreen } from './screens/QuestsScreen';
import { QuestToast } from './screens/QuestToast';
import { SettingsScreen } from './screens/SettingsScreen';
import { TutorialHint } from './screens/TutorialHint';
import { canShareMessage, userName } from './telegram';
import './App.css';

// Сцена с Pixi — отдельным чанком: меню не ждёт загрузки движка
const GameStage = lazy(() => import('./game/GameStage'));

/** «Поделиться» работает только в Telegram, с сервером и новым клиентом (Bot API 8.0+). */
const canShare = canSubmit && canShareMessage;

/** Фаза игры, открытый экран и сборка экранов из хуков. Логика — в hooks/, разметка — в screens/. */
export default function App() {
  const [phase, setPhase] = useState<Phase>('menu');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  // «Об игре» открывается из настроек — закрытие (кнопка, Esc, «Назад» Telegram) возвращает туда
  const close = useCallback(() => setOverlay((o) => (o === 'about' ? 'settings' : null)), []);

  const shell = useAppShell(phase, setPhase, overlay, close);
  const settings = useSettings();
  const save = useProgress(shell.festive);
  const tutorial = useTutorial(phase);
  const social = useSocial(save.store, overlay);
  const run = useRun(save.store, phase, setPhase);
  const { progress } = save;

  const { start: beginRun } = run;
  const { resetShare } = social;
  const { begin: beginTutorial } = tutorial;
  /** challenge — испытание дня; «Ещё раз» на экране итогов повторяет тот же режим. */
  const start = useCallback((challenge = false) => {
    beginRun(challenge);
    resetShare();
    beginTutorial();
    setPhase('playing');
  }, [beginRun, resetShare, beginTutorial]);

  const inGame = phase === 'playing' || phase === 'paused';
  // В испытании дня — одинаковое для всех снаряжение (без улучшений ангара), скин свой
  const loadout = useMemo(
    () => (run.daily ? challengeLoadout(save.loadout.skin, run.daily) : save.loadout),
    [run.daily, save.loadout],
  );

  return (
    <div className="app">
      <Suspense fallback={null}>
        <GameStage phase={phase} session={run.session} events={run.events} loadout={loadout} />
      </Suspense>

      {inGame && (
        <Hud
          score={run.score}
          combo={run.combo}
          challenge={run.daily !== null}
          weapon={run.weapon}
          coins={run.coins}
          lives={run.lives}
          soundOn={settings.soundOn}
          onToggleSound={settings.toggleSound}
          onPause={() => setPhase('paused')}
        />
      )}

      {tutorial.shown && <TutorialHint />}

      {phase === 'menu' && !overlay && (
        <MenuScreen
          skin={progress.skins.selected}
          pilot={userName}
          dailyCoins={save.daily.available ? save.daily.reward : null}
          questsReady={save.questsReady}
          showLeaders={apiEnabled}
          newFriends={canSubmit ? (social.referrals?.unclaimed ?? 0) : null}
          best={progress.best}
          coins={progress.coins}
          ready={run.ready}
          festive={shell.festive}
          onStart={() => start()}
          onChallenge={() => start(true)}
          onOpen={setOverlay}
        />
      )}

      {overlay === 'settings' && (
        <SettingsScreen settings={settings.settings} onChange={settings.update} onAbout={() => setOverlay('about')} onClose={close} />
      )}

      {overlay === 'about' && (
        <AboutScreen
          skin={progress.skins.selected}
          hasChannel={shell.hasChannel}
          onChannel={shell.openChannel}
          onPrivacy={shell.openPrivacy}
          onClose={close}
        />
      )}

      {overlay === 'hangar' && (
        <HangarScreen
          progress={progress}
          onBuy={save.buyUpgrade}
          onPickSkin={save.pickSkin}
          onPickWeapon={save.pickWeapon}
          festive={shell.festive}
          onClose={close}
        />
      )}

      {overlay === 'quests' && <QuestsScreen quests={progress.quests.active} onClaim={save.claimQuest} onClose={close} />}

      {overlay === 'leaders' && <LeadersScreen board={social.board} daily={social.dailyBoard} onInvite={() => setOverlay('friends')} onClose={close} />}

      {overlay === 'friends' && (
        <FriendsScreen
          referrals={social.referrals}
          asked={social.referralsAsked}
          onClaim={social.claimFriends}
          onInvite={social.invite}
          onClose={close}
        />
      )}

      {run.questToast && phase === 'playing' && <QuestToast quest={run.questToast} />}

      {overlay === 'daily' && save.daily.available && (
        <DailyScreen
          streak={save.daily.streak}
          onClaim={() => {
            save.claimDaily();
            close();
          }}
          onClose={close}
        />
      )}

      {phase === 'paused' && !overlay && (
        <PauseScreen
          score={run.score}
          onResume={() => setPhase('playing')}
          onSettings={() => setOverlay('settings')}
          onMenu={() => setPhase('menu')}
        />
      )}

      {phase === 'over' && (
        <OverScreen
          score={run.score}
          newRecord={run.newRecord}
          best={progress.best}
          rank={run.rank}
          daily={run.daily !== null}
          dailyRank={run.dailyRank}
          runCoins={run.coins}
          coins={progress.coins}
          share={canShare ? social.share : null}
          onShare={() => social.shareScore(run.score)}
          onRestart={() => start(run.daily !== null)}
          onMenu={() => setPhase('menu')}
        />
      )}
    </div>
  );
}
