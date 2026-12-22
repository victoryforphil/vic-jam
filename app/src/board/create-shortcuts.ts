type Key = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "repeat" | "isComposing" | "keyCode" | "defaultPrevented">;
type SpaceKey = Key & Pick<KeyboardEvent, "target" | "timeStamp">;

function plain(key: Key) {
  return !key.ctrlKey && !key.metaKey && !key.altKey && !key.isComposing && key.keyCode !== 229 && !key.defaultPrevented;
}

function plainSpace(key: Key) {
  return key.key === " " && !key.shiftKey && plain(key);
}

const tapMs = 300;

// A second tap in the Space-opened Create menu shares the same hold and cancellation rules.
export class SpaceTap {
  private started?: SpaceKey;
  private secondUntil?: number;

  press(key: SpaceKey, eligible: boolean, idle: boolean, second = false) {
    if (!eligible || !plainSpace(key) || (second && !this.withinSecondTap(key))) {
      this.cancel();
      return false;
    }
    this.started = !key.repeat && idle ? key : undefined;
    return true;
  }

  release(key: SpaceKey, eligible: boolean, second = false) {
    const started = this.started;
    const complete = !!started && eligible && plainSpace(key) && key.target === started.target &&
      key.timeStamp - started.timeStamp <= tapMs && (!second || this.withinSecondTap(key));
    this.cancel();
    if (complete && !second) this.secondUntil = key.timeStamp + tapMs;
    return complete;
  }

  private withinSecondTap(key: SpaceKey) {
    return this.secondUntil !== undefined && key.timeStamp <= this.secondUntil;
  }

  pointerMoved() {
    if (this.secondUntil !== undefined) this.cancel();
  }

  cancel() {
    this.started = undefined;
    this.secondUntil = undefined;
  }
}

type Label = { label: string; mnemonic?: string };

export function menuMnemonics<T extends Label>(items: T[]) {
  const used = new Set(items.flatMap(item => item.mnemonic ? [item.mnemonic] : []));
  return items.map(item => {
    const mnemonic = item.mnemonic ?? item.label.toLowerCase().match(/[a-z]/g)?.find(letter => !used.has(letter));
    if (mnemonic) used.add(mnemonic);
    return { item, mnemonic };
  });
}

export function runMenuMnemonic(key: Key, items: Iterable<{ dataset: { mnemonic?: string }; click: () => void }>) {
  if (!plain(key) || !/^[a-z]$/i.test(key.key)) return false;
  const letter = key.key.toLowerCase();
  for (const item of items) {
    if (item.dataset.mnemonic !== letter) continue;
    if (!key.repeat) item.click();
    return true;
  }
  return false;
}
