import { bus, type ToolCallRecord } from '../state/store';

/** One assistant / MCP tool call: name, args, result summary, and Undo for mutations. */
export function ToolCallCard({ call }: { call: ToolCallRecord }) {
  const historyId = call.output?.historyId;
  const undoable = historyId !== undefined && bus.history.some((h) => h.id === historyId);
  return (
    <div className={`toolcard${call.error ? ' err' : ''}`} data-testid="toolcard">
      <div>
        <span className="src">[{call.source}]</span> {call.name} {call.output ? '✓' : '✗'}
      </div>
      <div className="dim">{JSON.stringify(call.args)}</div>
      {call.repairs.length > 0 && <div className="dim">repaired: {call.repairs.map((r) => r.path).join(', ')}</div>}
      <div>{call.output ? call.output.summary : String(call.error?.error ?? '')}</div>
      {call.output?.image && (
        <img
          className="toolcard-still"
          src={`data:${call.output.image.mime};base64,${call.output.image.base64}`}
          width={call.output.image.width}
          height={call.output.image.height}
          alt={`Scope still: ${call.output.summary}`}
          data-testid="toolcard-still"
        />
      )}
      {undoable && (
        <button onClick={() => bus.undoTo(historyId)} data-testid="toolcard-undo">
          Undo
        </button>
      )}
    </div>
  );
}
