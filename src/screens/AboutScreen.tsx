import { version } from '../../package.json';
import type { SkinName } from '../game/balance';
import { skinImage } from '../game/shipFiles';
import { Screen } from '../ui/Screen';

const TITLE = 'Небесный патруль';
const ABOUT = 'Аркада про воздушный бой. Веди самолёт пальцем — он стреляет сам.';
const TIPS = [
  'Подбирай капсулы: оружие, жизнь, щит, магнит, бомба',
  'Каждые несколько волн прилетает флагман',
  'За монеты улучшай самолёт и покупай скины в ангаре',
];
const CHANNEL = 'Канал игры';
const PRIVACY = 'Политика конфиденциальности';
const BACK = 'Назад';

export function AboutScreen({
  skin,
  hasChannel,
  onChannel,
  onPrivacy,
  onClose,
}: {
  skin: SkinName;
  /** Есть ли у игры канал; нет — кнопки нет. */
  hasChannel: boolean;
  onChannel: () => void;
  onPrivacy: () => void;
  onClose: () => void;
}) {
  return (
    <Screen>
      <div className="logo" aria-hidden>
        <img src={skinImage(skin)} width={48} height={48} alt="" />
      </div>
      <h2 className="title small">{TITLE}</h2>
      <p className="version">v{version}</p>
      <p className="subtitle">{ABOUT}</p>
      <ul className="about-tips">
        {TIPS.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      {hasChannel && (
        <button className="btn ghost" onClick={onChannel}>
          {CHANNEL}
        </button>
      )}
      <button className="btn primary" onClick={onClose}>
        {BACK}
      </button>
      <button className="text-link" onClick={onPrivacy}>
        {PRIVACY}
      </button>
    </Screen>
  );
}
