import type { InputHTMLAttributes } from 'react';
import { bus } from '../state/store';

/**
 * A range input whose whole drag is one undo step (the command bus merges the changes of a
 * gesture). Keyboard steps stay separate.
 */
export function Slider(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return <input {...props} type="range" onPointerDown={() => bus.beginGesture()} onPointerUp={() => bus.endGesture()} onPointerCancel={() => bus.endGesture()} onBlur={() => bus.endGesture()} />;
}
