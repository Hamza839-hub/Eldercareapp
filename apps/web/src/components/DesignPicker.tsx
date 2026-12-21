import { useEffect, useState } from 'react';
import { Check, Palette, X } from 'lucide-react';
import {
  closeDesignPicker, designBeforePicker, DESIGN_IDS, DESIGN_INFO, getDesign, hasChosenDesign, openDesignPicker,
  setDesign, useDesign, usePickerOpen, type DesignId,
} from '../lib/design';
import { ThemeToggle } from './ThemeToggle';

/** A small drawing of a console screen. Its colours come from designs.css through data-preview, so it always shows that look. */
function Preview({ id }: { id: DesignId }) {
  return (
    <div className="dp-preview" data-preview={id} aria-hidden="true">
      <div className="dp-side">
        <span className="dp-logo" />
        <span className="dp-nav on" />
        <span className="dp-nav" />
        <span className="dp-nav" />
      </div>
      <div className="dp-main">
        <span className="dp-title">Operations</span>
        <div className="dp-stats">
          <span className="dp-stat"><i /></span>
          <span className="dp-stat"><i /></span>
        </div>
        <span className="dp-row"><b /><em>Order: Milk</em><u>Completed</u></span>
        <span className="dp-row"><b /><em>Panadol</em><u className="warn">Assigned</u></span>
        <span className="dp-btn">Open dispatch</span>
      </div>
    </div>
  );
}

/** The button that opens the picker. Sits beside the Light/Dark control. */
export function DesignButton({ className = '' }: { className?: string }) {
  return (
    <button type="button" className={`m-signout theme-toggle ${className}`} onClick={openDesignPicker} aria-label="Choose your look" title="Choose your look">
      <Palette size={16} /> Look
    </button>
  );
}

/**
 * Pick one of three complete looks. Choosing a card changes the real console behind the sheet at once; "Keep this
 * look" saves it, and closing any other way puts the old look back. Offered once, the first time it is opened.
 */
export function DesignPickerHost({ autoOpen = false }: { autoOpen?: boolean }) {
  const open = usePickerOpen();
  const current = useDesign();
  const [firstRun, setFirstRun] = useState(false);

  useEffect(() => {
    if (autoOpen && !hasChosenDesign()) { setFirstRun(true); openDesignPicker(); }
  }, [autoOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const finish = () => { setFirstRun(false); closeDesignPicker(); };
  const keep = () => { setDesign(getDesign(), true); finish(); };
  function cancel() {
    const before = designBeforePicker();
    // First time: closing keeps the default, so this sheet does not return on every visit.
    if (firstRun) setDesign(before ?? getDesign(), true);
    else if (before && before !== getDesign()) setDesign(before, false);
    finish();
  }

  return (
    <div className="modal-backdrop dp-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel(); }}>
      <div className="modal dp-sheet" role="dialog" aria-modal="true" aria-labelledby="dp-title">
        <header>
          <div>
            <h2 id="dp-title">Choose your look</h2>
            <p className="hint">Click one to try it. Change it any time from the sidebar.</p>
          </div>
          <div className="row">
            <ThemeToggle />
            <button type="button" className="icon-btn" onClick={cancel} aria-label="Close"><X size={18} /></button>
          </div>
        </header>
        <div className="dp-grid" role="radiogroup" aria-label="Look">
          {DESIGN_IDS.map((id) => {
            const info = DESIGN_INFO[id];
            const selected = id === current;
            return (
              <button key={id} type="button" role="radio" aria-checked={selected} className={`dp-card${selected ? ' on' : ''}`} onClick={() => setDesign(id, false)}>
                <Preview id={id} />
                <span className="dp-meta">
                  <strong>{info.label}{id === 'premium' ? <span className="dp-tag">Default</span> : null}</strong>
                  <span>{info.goodFor}</span>
                </span>
                <span className="dp-radio" aria-hidden="true">{selected ? <Check size={16} strokeWidth={3} /> : null}</span>
              </button>
            );
          })}
        </div>
        <footer className="dp-foot">
          <button type="button" className="btn btn-secondary" onClick={cancel}>{firstRun ? 'Not now' : 'Cancel'}</button>
          <button type="button" className="btn btn-primary" onClick={keep}>Keep this look</button>
        </footer>
      </div>
    </div>
  );
}
