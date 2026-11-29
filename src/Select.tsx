import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";

// Styled replacements for the browser's own <select> and <datalist> menus.
// Select takes the same <option>/<optgroup> children and a change handler
// shaped like a native one, so it drops in where a <select> was.

type Option = {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
};
type ChangeEvent = { target: { value: string } };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as any).children);
  return "";
}

function collect(children: ReactNode, group?: string, out: Option[] = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as any;
    if (child.type === "option") {
      const label = textOf(props.children);
      out.push({
        value: String(props.value ?? label),
        label,
        group,
        disabled: props.disabled,
      });
    } else if (child.type === "optgroup")
      collect(props.children, props.label, out);
    else if (child.type === Fragment) collect(props.children, group, out);
  });
  return out;
}

// The text of the <label> wrapping a control, without the control's own text,
// so the control is announced as "Status" rather than "Status Planned".
function useLabelText(root: React.RefObject<HTMLElement | null>) {
  const [text, setText] = useState("");
  useLayoutEffect(() => {
    const label = root.current?.closest("label");
    if (!label) return;
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-control-root]").forEach((n) => n.remove());
    const next = copy.textContent?.replace(/\s+/g, " ").trim() || "";
    if (next !== text) setText(next);
  });
  return text;
}

// Keeps a floating menu attached to its control, flipping above it when there
// is not enough room below, and following scrolling in dialogs.
function useMenuPosition(
  open: boolean,
  anchor: React.RefObject<HTMLElement | null>,
) {
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const below = innerHeight - r.bottom - 8;
      const above = r.top - 8;
      const up = below < 220 && above > below;
      setStyle({
        left: Math.max(8, Math.min(r.left, innerWidth - r.width - 8)),
        minWidth: r.width,
        maxWidth: Math.max(r.width, Math.min(420, innerWidth - 16)),
        maxHeight: Math.min(320, up ? above : below),
        ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    };
    place();
    addEventListener("scroll", place, true);
    addEventListener("resize", place);
    return () => {
      removeEventListener("scroll", place, true);
      removeEventListener("resize", place);
    };
  }, [open]);
  return style;
}

function useOutsideClose(
  open: boolean,
  parts: React.RefObject<HTMLElement | null>[],
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!parts.some((p) => p.current?.contains(e.target as Node))) close();
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, [open]);
}

function Menu({
  id,
  label,
  style,
  menuRef,
  options,
  active,
  selected,
  search,
  onActive,
  onPick,
}: {
  id: string;
  label: string;
  style: CSSProperties;
  menuRef: React.RefObject<HTMLDivElement | null>;
  options: Option[];
  active: number;
  selected?: string;
  search?: ReactNode;
  onActive: (i: number) => void;
  onPick: (o: Option) => void;
}) {
  useEffect(() => {
    menuRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return createPortal(
    <div
      ref={menuRef}
      className="select-menu"
      style={style}
      // The menu renders outside its dialog; keep its clicks from reaching
      // handlers on the dialog's backdrop or rows behind it.
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {search}
      <ul id={id} role="listbox" aria-label={label}>
        {!options.length && (
          <li role="presentation" className="select-empty">
            No matches
          </li>
        )}
        {options.map((o, i) => (
          <Fragment key={i}>
            {o.group && o.group !== options[i - 1]?.group && (
              <li role="presentation" className="select-group">
                {o.group}
              </li>
            )}
            <li
              id={`${id}-${i}`}
              data-index={i}
              data-value={o.value}
              role="option"
              aria-selected={o.value === selected}
              aria-disabled={o.disabled || undefined}
              className={
                "select-option" +
                (i === active ? " active" : "") +
                (o.disabled ? " disabled" : "")
              }
              // Keep focus on the control so dialogs and keyboard use stay put.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== active && onActive(i)}
              onClick={() => !o.disabled && onPick(o)}
            >
              <span>{o.label}</span>
              {o.value === selected && <Check size={14} aria-hidden="true" />}
            </li>
          </Fragment>
        ))}
      </ul>
    </div>,
    document.body,
  );
}

// Long lists are sorted A to Z and get a search box. Entries like "All
// vehicles" or "Choose an item" stay pinned at the top in their own order.
const LONG_LIST = 8;
const pinned = (o: Option) => o.value === "" || /^All\s/.test(o.label);
function arrange(options: Option[]) {
  const rest = options.filter((o) => !pinned(o));
  if (rest.length <= LONG_LIST) return { options, long: false };
  const groups = [...new Set(rest.map((o) => o.group))];
  const sorted = [...rest].sort(
    (a, b) =>
      groups.indexOf(a.group) - groups.indexOf(b.group) ||
      a.label.localeCompare(b.label, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
  );
  return { options: [...options.filter(pinned), ...sorted], long: true };
}

export function Select({
  value,
  onChange,
  children,
  disabled,
  required,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  value: string | number | null | undefined;
  onChange: (e: ChangeEvent) => void;
  children: ReactNode;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const { options: all, long } = arrange(collect(children));
  const current = String(value ?? "");
  const shown = all.find((o) => o.value === current) ?? all[0];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const menuId = useId();
  const labelText = useLabelText(root);
  const label = ariaLabel || labelText;
  const style = useMenuPosition(open, button);
  const words = query.toLowerCase().trim();
  const options = words
    ? all.filter((o) => o.label.toLowerCase().includes(words))
    : all;
  const close = (refocus = false) => {
    setOpen(false);
    setQuery("");
    if (refocus) button.current?.focus();
  };
  useOutsideClose(open, [root, menu], () => close());
  const show = (text = "") => {
    setQuery(text);
    setActive(
      text
        ? 0
        : Math.max(
            0,
            all.findIndex((o) => o.value === current),
          ),
    );
    setOpen(true);
  };
  const pick = (o: Option) => {
    close(true);
    if (o.value !== current) onChange({ target: { value: o.value } });
  };
  const move = (from: number, step: number) => {
    for (let i = from + step; i >= 0 && i < options.length; i += step)
      if (!options[i].disabled) return i;
    return from;
  };
  const typeahead = (key: string) => {
    const now = Date.now();
    const t = typed.current;
    t.text = (now - t.at > 700 ? "" : t.text) + key.toLowerCase();
    t.at = now;
    const index = all.findIndex((o) => o.value === current);
    const start = open ? active : Math.max(0, index);
    const order = [
      ...all.slice(start + (t.text.length === 1 ? 1 : 0)),
      ...all.slice(0, start + 1),
    ];
    const hit = order.find(
      (o) => !o.disabled && o.label.toLowerCase().startsWith(t.text),
    );
    if (!hit) return;
    if (open) setActive(all.indexOf(hit));
    else pick(hit);
  };
  // Keys shared by the button and the search box while the menu is open.
  const navigate = (e: React.KeyboardEvent, typing: boolean) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive(move(active, e.key === "ArrowDown" ? 1 : -1));
    } else if (!typing && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      setActive(e.key === "Home" ? move(-1, 1) : move(options.length, -1));
    } else if (e.key === "Enter" || (!typing && e.key === " ")) {
      e.preventDefault();
      if (options[active] && !options[active].disabled) pick(options[active]);
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close(true);
    } else return false;
    return true;
  };
  const search = long && (
    <div className="select-search">
      <Search size={14} aria-hidden="true" />
      <input
        autoFocus
        type="text"
        role="searchbox"
        aria-label={"Search " + (label || "options")}
        aria-controls={menuId}
        aria-activedescendant={
          options.length ? `${menuId}-${active}` : undefined
        }
        placeholder="Type to search…"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => navigate(e, true)}
      />
    </div>
  );
  return (
    <span
      ref={root}
      data-control-root
      className={"select-root " + (className || "")}
    >
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        className="select"
        aria-label={label || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-activedescendant={
          open && !long ? `${menuId}-${active}` : undefined
        }
        aria-required={required || undefined}
        data-value={current}
        disabled={disabled}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          button.current?.focus();
          open ? close() : show();
        }}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") return show();
          const letter = e.key.length === 1 && !e.ctrlKey && !e.metaKey;
          if (!open) {
            if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
              e.preventDefault();
              show();
            } else if (letter && long) {
              // Typing on a long list starts a search with that letter.
              e.preventDefault();
              show(e.key);
            } else if (letter) typeahead(e.key);
            return;
          }
          if (!navigate(e, false) && letter && !long) typeahead(e.key);
        }}
      >
        <span className="select-value">{shown?.label}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {required && (
        // Lets the form's own required-field check cover this control.
        <input
          className="select-validator"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={current}
          onChange={() => {}}
          onFocus={() => button.current?.focus()}
        />
      )}
      {open && (
        <Menu
          id={menuId}
          label={label}
          style={style}
          menuRef={menu}
          options={options}
          active={active}
          selected={current}
          search={search}
          onActive={setActive}
          onPick={pick}
        />
      )}
    </span>
  );
}

// A text field with a styled suggestion menu, replacing <datalist>. Any text
// can still be typed.
export function SuggestInput({
  value,
  onChange,
  suggestions,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const labelText = useLabelText(root);
  const query = value.trim().toLowerCase();
  const options: Option[] = suggestions
    .filter((s) => s.toLowerCase().includes(query) && s !== value)
    .map((s) => ({ value: s, label: s }));
  const showing = open && options.length > 0;
  const style = useMenuPosition(showing, input);
  useOutsideClose(showing, [root, menu], () => setOpen(false));
  const pick = (o: Option) => {
    onChange(o.value);
    setOpen(false);
    setActive(-1);
  };
  return (
    <span ref={root} data-control-root className="select-root">
      <input
        ref={input}
        role="combobox"
        aria-label={labelText || undefined}
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={showing ? menuId : undefined}
        aria-activedescendant={
          showing && active >= 0 ? `${menuId}-${active}` : undefined
        }
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            const n = options.length;
            if (n)
              setActive((a) =>
                e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n,
              );
          } else if (e.key === "Enter" && showing && active >= 0) {
            e.preventDefault();
            pick(options[active]);
          } else if (e.key === "Escape" && showing) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {showing && (
        <Menu
          id={menuId}
          label={labelText}
          style={style}
          menuRef={menu}
          options={options}
          active={active}
          onActive={setActive}
          onPick={pick}
        />
      )}
    </span>
  );
}
