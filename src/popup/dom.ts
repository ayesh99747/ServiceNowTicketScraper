export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function element(tag: string, text = "", className = ""): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

export function choice(label: string, checked: boolean, onToggle: (checked: boolean) => void): HTMLLabelElement {
  const row = element("label", "", "choice") as HTMLLabelElement;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => onToggle(box.checked));
  row.append(box, element("span", label));
  return row;
}
