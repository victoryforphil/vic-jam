import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { TextInput } from "../components/instrument/fields";
import { maxDrawingName } from "./custom-drawings";

export function DrawingName({ initial, title, submit, close }: {
  initial: string;
  title: string;
  submit: (name: string) => void;
  close: () => void;
}) {
  const [name, setName] = useState(initial);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.select();
    return () => el.close();
  }, []);

  return <dialog ref={dialog} className="drawing-name" aria-label={title} onCancel={event => {
    event.preventDefault();
    close();
  }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={event => {
      event.preventDefault();
      if (name.trim()) submit(name.trim());
    }}>
      <h2>{title}</h2>
      <TextInput ref={input} label="Drawing name" value={name} onChange={setName} maxLength={maxDrawingName} />
      <div className="drawing-name-actions">
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
      </div>
    </form>
  </dialog>;
}
