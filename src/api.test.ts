import { describe, expect, it } from 'vitest';
import { parseClaim, parseDailyBoard, parseLeaderboard, parseReferrals, parseShare, parseSubmit } from './api';

describe('parseLeaderboard', () => {
  it('нормальный ответ сервера', () => {
    const data = {
      top: [{ name: 'Мария', score: 900 }],
      me: { rank: 2, score: 500 },
      friends: [
        { name: 'Мария', score: 900, me: false },
        { name: 'Антон', score: 500, me: true },
      ],
    };
    expect(parseLeaderboard(data)).toEqual(data);
    expect(parseLeaderboard({ top: [], me: null, friends: null })).toEqual({ top: [], me: null, friends: null });
  });

  it('старый сервер без друзей — friends: null', () => {
    expect(parseLeaderboard({ top: [], me: null })).toEqual({ top: [], me: null, friends: null });
  });

  it('битые строки отбрасываются, битое «моё место» — null', () => {
    const data = {
      top: [{ name: 'Ок', score: 10 }, { name: 5, score: 1 }, null, { name: 'Б', score: '7' }],
      me: { rank: '1' },
      friends: [{ name: 'Друг', score: 3, me: 'да' }, { score: 1 }],
    };
    expect(parseLeaderboard(data)).toEqual({
      top: [{ name: 'Ок', score: 10 }],
      me: null,
      friends: [{ name: 'Друг', score: 3, me: false }],
    });
  });

  it('ответ не той формы', () => {
    for (const data of [null, 'x', {}, { top: 'x' }]) expect(parseLeaderboard(data)).toBeNull();
  });
});

describe('parseSubmit', () => {
  it('рекорд и место', () => {
    expect(parseSubmit({ best: 500, rank: 3 })).toEqual({ best: 500, rank: 3, daily: null });
    expect(parseSubmit({ best: 500 })).toBeNull();
    expect(parseSubmit(null)).toBeNull();
  });
});

describe('parseSubmit: испытание дня', () => {
  it('место в таблице дня, если партия была испытанием', () => {
    expect(parseSubmit({ best: 500, rank: 3, daily: { best: 320, rank: 7 } })).toEqual({ best: 500, rank: 3, daily: { best: 320, rank: 7 } });
    expect(parseSubmit({ best: 500, rank: 3, daily: null })?.daily).toBeNull();
    expect(parseSubmit({ best: 500, rank: 3, daily: { best: 'x' } })?.daily).toBeNull();
  });
});

describe('parseDailyBoard', () => {
  it('день, топ и своё место', () => {
    const data = { day: '2026-12-22', top: [{ name: 'Мария', score: 900 }], me: { rank: 4, score: 120 } };
    expect(parseDailyBoard(data)).toEqual(data);
    expect(parseDailyBoard({ day: '2026-12-22', top: [], me: null })).toEqual({ day: '2026-12-22', top: [], me: null });
  });

  it('битые строки отбрасываются, ответ не той формы — null', () => {
    expect(parseDailyBoard({ day: 'd', top: [{ name: 'Ок', score: 1 }, { name: 2 }], me: { rank: '1' } })).toEqual({
      day: 'd',
      top: [{ name: 'Ок', score: 1 }],
      me: null,
    });
    for (const data of [null, {}, { day: 1, top: [] }, { day: 'd', top: 'x' }]) expect(parseDailyBoard(data)).toBeNull();
  });
});

describe('parseShare', () => {
  it('id подготовленного сообщения', () => {
    expect(parseShare({ id: 'abc' })).toBe('abc');
    for (const data of [null, {}, { id: '' }, { id: 5 }]) expect(parseShare(data)).toBeNull();
  });
});

describe('parseReferrals', () => {
  it('ссылка и счётчики друзей', () => {
    const data = { link: 'https://t.me/b/play?startapp=ref_1', invited: 3, unclaimed: 1 };
    expect(parseReferrals(data)).toEqual(data);
    expect(parseReferrals({ link: null, invited: 0, unclaimed: 0 })).toEqual({ link: null, invited: 0, unclaimed: 0 });
  });

  it('ответ не той формы', () => {
    for (const data of [null, {}, { invited: 1 }, { invited: 1, unclaimed: 2 }, { invited: '1', unclaimed: 0 }]) {
      expect(parseReferrals(data)).toBeNull();
    }
  });
});

describe('parseClaim', () => {
  it('сколько друзей засчитать', () => {
    expect(parseClaim({ claimed: 2 })).toBe(2);
    expect(parseClaim({ claimed: 0 })).toBe(0);
    for (const data of [null, {}, { claimed: -1 }, { claimed: 1.5 }]) expect(parseClaim(data)).toBeNull();
  });
});
