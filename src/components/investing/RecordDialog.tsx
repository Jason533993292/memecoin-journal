import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Download, X } from "lucide-react";
import { investingLimit, type InvestingBook } from "@/lib/investing";
import { EditorFields } from "./Editors";
import { Guide, Policy } from "./Guide";
import { download, readBackup, updateBook, type Editor, type Page } from "./workspace";
import type { useBook } from "./useBook";

function heading(editor: Editor) {
  const edit = "item" in editor && editor.item ? "Edit" : "New";
  switch (editor.kind) {
    case "fill":
      return editor.plan
        ? "Record completed purchase"
        : editor.item
          ? "Edit transaction"
          : editor.swing
            ? editor.side === "sell"
              ? "Log swing exit"
              : "Log swing buy"
            : "Log spot trade";
    case "swing":
      return edit + " swing plan";
    case "strategy":
      return edit + " strategy";
    case "recurring":
      return edit + " purchase reminder";
    case "thesis":
      return edit + " investment thesis";
    case "review":
      return "Review swing";
    case "price":
      return editor.item ? "Update price" : "Add price";
    case "reschedule":
      return "Reschedule swing review";
    case "remove":
      return "Delete record?";
    case "removeReview":
      return "Remove review?";
    case "tour":
      return "Crypto tutorial";
    case "privacy":
      return "Investing privacy policy";
    case "terms":
      return "Investing terms of service";
    case "data":
      return "Data & export";
  }
}

function Dialog({
  title,
  children,
  dismiss,
  busy,
  wide,
}: {
  wide: boolean;
  title: string;
  children: ReactNode;
  dismiss: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "cj-dialog cj-dialog-wide" : "cj-dialog"}
      aria-labelledby="investing-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div>
        <header className="cj-row">
          <h2 id="investing-editor-title">{title}</h2>
          <button
            type="button"
            className="cj-action"
            disabled={busy}
            aria-label="Close panel"
            onClick={dismiss}
          >
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

type BookState = ReturnType<typeof useBook>;
export function SaveProblem({ state, close }: { state: BookState; close?: () => void }) {
  if (!state.error) return null;
  const draft = state.conflict;
  return (
    <div className="cj-problem" role="alert">
      <p>{state.error}</p>
      {draft && (
        <div className="cj-actions">
          <button type="button" className="cj-action" onClick={() => download(draft, true)}>
            Export unsaved version
          </button>
          <button
            type="button"
            className="cj-action"
            disabled={state.busy}
            onClick={async () => {
              if (
                window.confirm("Discard your unsaved changes and load the most recent records?") &&
                (await state.reload())
              )
                close?.();
            }}
          >
            Reload latest
          </button>
        </div>
      )}
    </div>
  );
}

export default function RecordDialog({
  state,
  editor,
  close,
  finish,
  full,
}: {
  state: BookState;
  editor: Editor;
  close: () => void;
  finish: (page?: Page, id?: string) => void;
  full: (kind: "privacy" | "terms") => void;
}) {
  const { busy, save, setError, snapshot, conflict } = state;
  const [restored, setRestored] = useState<InvestingBook>();
  const [clear, setClear] = useState(false);
  const [reading, setReading] = useState(false);
  const dirty = useRef(false);
  const writing = useRef(false);
  const title = heading(editor);
  const removing = editor.kind === "remove" || editor.kind === "removeReview";
  const data = editor.kind === "data";
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty.current && !writing.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  if (!snapshot) return null;
  const { book, usedBytes } = snapshot;
  function dismiss() {
    if (busy || reading || writing.current) return;
    if (dirty.current && !conflict && !window.confirm("Discard your unsaved changes?")) return;
    close();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current || busy || conflict || reading || (data && !restored && !clear)) return;
    writing.current = true;
    try {
      const next = updateBook(book, editor, new FormData(event.currentTarget), restored);
      const message = restored
        ? "Investing records restored"
        : clear
          ? "Investing records cleared"
          : removing
            ? "Removed"
            : "Saved";
      if (await save(next, message)) {
        dirty.current = false;
        if (editor.kind === "swing" && !editor.item) finish("Swings", next.swings?.at(-1)?.id);
        else if (editor.kind === "strategy" && !editor.item) finish("Strategies");
        else if (editor.kind === "thesis" && !editor.item) finish("Theses");
        else if (editor.kind === "recurring" && !editor.item) finish("Recurring");
        else if (editor.kind === "data") finish("Overview");
        else close();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Check the form and try again.");
    } finally {
      writing.current = false;
    }
  }
  const action = removing
    ? "Remove"
    : restored
      ? "Replace investing records"
      : clear
        ? "Clear investing records"
        : "Save";
  return (
    <Dialog wide={editor.kind === "swing"} title={title} busy={busy || reading} dismiss={dismiss}>
      {editor.kind === "tour" ? (
        <div className="cj-body">
          <Guide finish={finish} />
        </div>
      ) : editor.kind === "privacy" || editor.kind === "terms" ? (
        <div className="cj-body">
          <Policy privacy={editor.kind === "privacy"} full={() => full(editor.kind)} />
        </div>
      ) : (
        <form
          onSubmit={submit}
          onChange={() => {
            if (!data) dirty.current = true;
          }}
        >
          <div className="cj-body">
            <fieldset className="cj-stack" disabled={busy || reading || !!conflict}>
              {data ? (
                <>
                  <p>
                    Export a private JSON copy of this workspace. The file contains your notes and amounts.
                    Store it somewhere safe.
                  </p>
                  <button type="button" className="cj-action" onClick={() => download(book)}>
                    <Download />
                    Export investing records
                  </button>
                  <div className="cj-callout">
                    <strong>Preview storage · {Math.ceil((100 * usedBytes) / investingLimit)}% used</strong>
                    <p>
                      {usedBytes.toLocaleString("en-US")} of {investingLimit.toLocaleString("en-US")} bytes,
                      including shared account preferences.
                    </p>
                  </div>
                  <label className="cj-field">
                    Restore an investing export
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        setClear(false);
                        setRestored(undefined);
                        setError("");
                        if (!file) return;
                        setReading(true);
                        try {
                          if (file.size > 500000) throw new Error("Choose a JSON file smaller than 500 KB.");
                          setRestored(readBackup(await file.text()));
                        } catch (error) {
                          setError(error instanceof Error ? error.message : "Unable to open the file.");
                        } finally {
                          setReading(false);
                        }
                      }}
                    />
                  </label>
                  {restored ? (
                    <div className="cj-callout">
                      <strong>Replace this workspace with the file?</strong>
                      <p>
                        {restored.transactions.length} fills · {restored.swings?.length ?? 0} swings ·{" "}
                        {restored.strategies?.length ?? 0} strategies · {restored.plans.length} reminders ·{" "}
                        {restored.theses.length} theses · {restored.marks?.length ?? 0} prices
                      </p>
                      <p>This replaces all current investing records. Export the current version first.</p>
                    </div>
                  ) : (
                    <button type="button" className="cj-link cj-loss" onClick={() => setClear(!clear)}>
                      {clear ? "Cancel clearing" : "Clear investing data…"}
                    </button>
                  )}
                  {clear && (
                    <p>
                      This permanently removes all investing records from the active account. Your memecoin
                      trades and sign-in stay in place.
                    </p>
                  )}
                  {(restored || clear) && (
                    <label key={restored ? "replace" : "clear"} className="cj-field">
                      Type {restored ? "REPLACE" : "CLEAR"} to confirm
                      <input name="confirm" required autoComplete="off" />
                    </label>
                  )}
                </>
              ) : (
                <EditorFields editor={editor} book={book} />
              )}
            </fieldset>
          </div>
          <footer className="cj-stack">
            <SaveProblem state={state} close={close} />
            <div className="cj-actions">
              <button type="button" className="cj-action" disabled={busy || reading} onClick={dismiss}>
                {data ? "Close" : "Cancel"}
              </button>
              {(!data || restored || clear) && (
                <button
                  type="submit"
                  className={removing || data ? "cj-danger" : "cj-primary"}
                  disabled={busy || reading || !!conflict}
                >
                  {busy ? "Saving…" : action}
                </button>
              )}
            </div>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
