import { Application } from '@pixi/react';
import type { ComponentProps } from 'react';
import { Game } from './Game';

/**
 * Pixi-холст со сценой. App грузит его лениво (React.lazy), поэтому Pixi — в отдельном чанке:
 * меню показывается сразу, а движок докачивается параллельно.
 */
export default function GameStage(props: ComponentProps<typeof Game>) {
  return (
    <Application
      resizeTo={window}
      backgroundAlpha={0}
      antialias
      autoDensity
      resolution={Math.min(window.devicePixelRatio || 1, 2)}
    >
      <Game {...props} />
    </Application>
  );
}
