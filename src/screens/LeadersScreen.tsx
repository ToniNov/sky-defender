import { useState } from 'react';
import type { LeaderEntry } from '../api';
import type { BoardState, DailyBoardState } from '../hooks/useSocial';
import { Screen } from '../ui/Screen';

const LOADING = 'Загрузка…';
const UNAVAILABLE = 'Таблица сейчас недоступна. Попробуй позже.';
const EMPTY = 'Пока здесь никого нет — стань первым!';
const DAILY_EMPTY = 'Сегодня испытание ещё никто не прошёл — стань первым!';
const DAILY_HINT = 'Испытание дня: у всех одни и те же волны, без улучшений ангара. Таблица обновляется в 03:00 по Москве.';

type Tab = 'all' | 'today' | 'friends';

export function LeadersScreen({
  board,
  daily,
  onInvite,
  onClose,
}: {
  board: BoardState;
  /** Таблица испытания дня. */
  daily: DailyBoardState;
  onInvite: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('all');
  const loaded = board !== 'loading' && board !== null ? board : null;
  // друзей видно только в Telegram: вне него сервер не знает, кто ты
  const friends = loaded?.friends ?? null;
  const dailyLoaded = daily !== 'loading' && daily !== null ? daily : null;
  return (
    <Screen>
      <h2 className="title small">Лидеры</h2>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>
          Все
        </button>
        <button role="tab" aria-selected={tab === 'today'} onClick={() => setTab('today')}>
          Сегодня
        </button>
        {friends && (
          <button role="tab" aria-selected={tab === 'friends'} onClick={() => setTab('friends')}>
            Друзья
          </button>
        )}
      </div>
      {tab === 'today' ? (
        <>
          <p className="best">{DAILY_HINT}</p>
          {daily === 'loading' ? (
            <p className="subtitle">{LOADING}</p>
          ) : daily === null ? (
            <p className="subtitle">{UNAVAILABLE}</p>
          ) : daily.top.length === 0 ? (
            <p className="subtitle">{DAILY_EMPTY}</p>
          ) : (
            <LeaderList entries={daily.top} />
          )}
          {dailyLoaded?.me && (
            <p className="record">
              Твоё место сегодня: {dailyLoaded.me.rank} · {dailyLoaded.me.score}
            </p>
          )}
        </>
      ) : board === 'loading' ? (
        <p className="subtitle">{LOADING}</p>
      ) : board === null ? (
        <p className="subtitle">{UNAVAILABLE}</p>
      ) : tab === 'friends' && friends ? (
        <>
          {friends.length > 0 && <LeaderList entries={friends} />}
          {!friends.some((f) => !f.me) && (
            <>
              <p className="subtitle">Позови друзей по своей ссылке — здесь появятся их рекорды.</p>
              <button className="btn ghost" onClick={onInvite}>
                Позвать друзей
              </button>
            </>
          )}
        </>
      ) : board.top.length === 0 ? (
        <p className="subtitle">{EMPTY}</p>
      ) : (
        <LeaderList entries={board.top} />
      )}
      {tab === 'all' && loaded?.me && (
        <p className="record">
          Твоё место: {loaded.me.rank} · {loaded.me.score}
        </p>
      )}
      <button className="btn primary" onClick={onClose}>
        Готово
      </button>
    </Screen>
  );
}

function LeaderList({ entries }: { entries: (LeaderEntry & { me?: boolean })[] }) {
  return (
    <ol className="leaders">
      {entries.map((e, i) => (
        <li className={e.me ? 'leader me' : 'leader'} key={i}>
          <span className="leader-rank">{i + 1}</span>
          <span className="leader-name">{e.me ? `${e.name} (ты)` : e.name}</span>
          <span className="leader-score">{e.score}</span>
        </li>
      ))}
    </ol>
  );
}
