/**
 * Mock workspace record pages. Component and class names follow public code that reads live
 * workspaces. As there, a field's controls exist only while it is near the viewport, an activity
 * tile fills in once scrolled to, and records in other tabs stay in the page, hidden.
 */

const ID = "0123456789abcdef0123456789abcdef";
const HIDDEN_ID = "e".repeat(32);

export interface WorkspaceField {
  name: string;
  /** Shadow content of the field's shell once rendered. */
  html: string;
  style?: string;
  /** Never renders, as some listed fields do on real forms. */
  dead?: boolean;
}
export interface WorkspaceTile {
  tag?: string;
  label: string;
  author?: string;
  time: string;
  body: string;
  extra?: string;
}
export interface WorkspacePage {
  sections: { title: string; fields: WorkspaceField[]; folded?: boolean }[];
  tiles?: WorkspaceTile[];
  /** Overrides the count the stream states. */
  total?: number;
  /** Translated compose tabs, by field name. */
  compose?: Record<string, string>;
  background?: WorkspacePage;
}

const shadow = (tag: string, attributes: string, content: string) =>
  `<${tag} ${attributes}><template shadowrootmode="open">${content}</template></${tag}>`;

const label = (text: string) => `<label><span>${text}</span></label>`;
export const input = (name: string, title: string, value: string): WorkspaceField => ({
  name,
  html: shadow("now-input", `name="${name}"`, `${label(title)}<input value="${value}">`),
});
export const dropdown = (name: string, title: string, code: string, shown: string): WorkspaceField => ({
  name,
  html: shadow("now-select", `name="${name}" value="${code}"`, `${label(title)}<button class="now-select-trigger" aria-haspopup="listbox"><span>${shown}</span></button>`),
});

function record({ sections, tiles, total, compose }: WorkspacePage, visible: boolean): string {
  const json = (value: unknown) => JSON.stringify(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const form = shadow(
    "now-record-form-section-column-layout",
    "",
    `<style>:host{display:block;height:400px;overflow-y:auto}[name]{display:block;min-height:120px}</style>
     <div class="sn-form-column-layout-sections">${sections
       .map(
         ({ title, fields, folded }) => `<section class="sn-section"><div class="sn-section-header"><button>${title}</button></div>
           <div class="content" style="${folded ? "display:none" : ""}"><div class="sn-section-form-row"><div class="sn-section-form-column">${fields
             .map((f) => `<sn-record-input-connected name="${f.name}" style="${f.style ?? ""}" ${f.dead ? "" : `data-html="${json(f.html)}"`}></sn-record-input-connected>`)
             .join("")}</div></div></div></section>`,
       )
       .join("")}</div>`,
  );
  const stream =
    tiles &&
    shadow(
      "now-activity-stream-connected",
      "",
      `<style>:host{display:block}.sn-as{height:300px;overflow-y:auto}.activities-container>*{display:block;min-height:60px}</style>
       <div class="sn-as"><span>${total ?? tiles.length} total activities.</span><div class="activities-container">${tiles
         .map((t) => {
           const card = `<article class="sn-as-card"><header class="sn-as-card-header"><div id="card-title"><span class="title-text">${t.author ?? "Abel Tuter"}</span></div>
             <div class="sn-as-card-header-bottom"><span class="meta">${t.label}</span> • <time>${t.time}</time></div></header>
             <div class="sn-as-card-body-journal" style="white-space:pre-wrap">${t.body}</div>${t.extra ?? ""}</article>`;
           return `<${t.tag ?? "journal-tile"} data-sticky data-html="${json(card)}"></${t.tag ?? "journal-tile"}>`;
         })
         .join("")}</div></div>`,
    );
  const composeBox =
    compose &&
    shadow(
      "now-activity-stream-compose-connected",
      "",
      Object.entries(compose).map(([id, text]) => `<button class="now-tab" data-itemid="${id}"><span class="now-tab-label">${text}</span></button>`).join(""),
    );
  return `<div style="${visible ? "" : "display:none"}">${shadow("sn-record-page", "", `${form}${composeBox ?? ""}${stream ?? ""}`)}</div>`;
}

const SCRIPT = `<script>
  // Renders what is near its scroll pane. Fields are dropped again when they leave it, tiles are not.
  const watch = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.dataset.html) {
        const shadow = el.attachShadow({ mode: "open" });
        new IntersectionObserver(([entry]) => setTimeout(() => {
          if (entry.isIntersecting) { if (!shadow.firstChild) shadow.setHTMLUnsafe(JSON.parse(el.dataset.html)); }
          else if (!("sticky" in el.dataset)) shadow.replaceChildren();
        }, 20)).observe(el);
      }
      if (el.shadowRoot && !el.dataset.html) watch(el.shadowRoot);
    }
  };
  watch(document);
</script>`;

export const workspace = (page: WorkspacePage) =>
  `<!doctype html><html><body><macroponent-shell><template shadowrootmode="open">${page.background ? record(page.background, false) : ""}${record(page, true)}</template></macroponent-shell>${SCRIPT}</body></html>`;

export const WORKSPACE_PATH = `/now/sow/record/incident/${ID}/params/selected-tab-index/1`;

export const longIncident: WorkspacePage = {
  sections: [
    {
      title: "Overview",
      fields: [
        input("number", "Number", "INC0020002"),
        { name: "caller_id", html: shadow("now-record-reference", `name="caller_id" value="${ID}"`, `${label("Caller")}<input value="Beth Anglin"><button>Lookup</button>`) },
        dropdown("state", "State", "2", "In Progress"),
        dropdown("contact_type", "Channel", "", "-- None --"),
        { name: "watch_list", html: `${label("Watch list")}${shadow("now-pill", "", "<span>Abel Tuter</span><button>Remove</button>")}${shadow("now-pill", "", "<span>Fred Luddy</span>")}<input value="">` },
        { ...input("policy", "Hidden by policy", "do not export"), style: "display:none" },
        { name: "secret", html: '<label>Token</label><input type="password" value="hunter2">' },
      ],
    },
    {
      title: "Details",
      fields: [
        { name: "active", html: shadow("now-checkbox", "", `<input type="checkbox" checked>${label("Active")}`) },
        { name: "description", html: `${label("Description")}<textarea>Line one\nLine two</textarea>` },
        { name: "rich", html: `${label("Rich text")}<div contenteditable="true"><p>One</p><p>Two</p></div>` },
        { name: "opened_by", html: `${label("Opened by")}<span class="read-only">System Administrator</span>` },
        { name: "owner", html: `${label("Owner")}<input value="${HIDDEN_ID}">` },
        { name: "work_notes", html: "", dead: true },
      ],
    },
  ],
  tiles: Array.from({ length: 20 }, (_, i) => ({
    label: i % 2 ? "Work notes" : "Additional comments",
    time: `2026-02-${String(28 - i).padStart(2, "0")} 10:00:00`,
    body: `Entry ${20 - i}\nsecond line`,
  })),
  compose: { comments: "Additional comments (Customer visible)", work_notes: "Work notes (Private)" },
  background: { sections: [{ title: "Overview", fields: [input("number", "Number", "INC-WRONG"), ...Array.from({ length: 30 }, (_, i) => input(`f${i}`, `F${i}`, "WRONG"))] }], tiles: [{ label: "Work notes", time: "2026-01-01 00:00:00", body: "WRONG" }] },
};

export interface FormVariant {
  mode?: "open" | "closed";
  formTag?: string;
  formStyle?: string;
  fieldTag?: string;
}
/** A fully rendered form whose wrappers differ from the usual ones. */
export function variantForm({ mode = "open", formTag = "now-record-form-section-column-layout", formStyle = "display:block", fieldTag = "sn-record-input-connected" }: FormVariant): string {
  const nest = (tag: string, attributes: string, content: string) => `<${tag} ${attributes}><template shadowrootmode="${mode}">${content}</template></${tag}>`;
  const field = (name: string, title: string, value: string) => nest(fieldTag, `name="${name}"`, nest("now-input", "", `${label(title)}<input value="${value}">`));
  const form = (number: string) => nest(formTag, `style="${formStyle}"`, `<div class="column">${field("number", "Number", number)}${field("short_description", "Short description", "Email is down")}</div>`);
  return `<!doctype html><html><body>${nest("macroponent-f51912f4c700201072b211d4d8c26010", "", `<div style="display:none">${form("INC-WRONG")}</div>${form("INC0009009")}`)}</body></html>`;
}

export const OVERVIEW_PATH = `/now/sow/record/incident/${"b".repeat(32)}`;
/**
 * A record opened on its Overview tab, which shows a few fields of its own. As on real pages, the
 * form does not exist until Details is first opened, and another record's tabs are there, hidden.
 */
export function overview(detailsLabel = "Details", summaryTag = "", detailsName = ""): string {
  const field = (name: string, title: string, value: string) =>
    shadow("sn-record-input-connected", `name="${name}"`, `${label(title)}<input value="${value}">`);
  const tabs = (selected: string) =>
    shadow("now-tabs", "", `<div role="tablist">${["Overview", detailsLabel, "Related records"].map((text) => `<button role="tab" class="now-tab" ${text === detailsLabel && detailsName ? `data-itemid="${detailsName}"` : ""} ${text === selected ? 'aria-selected="true"' : ""}><span class="now-tab-label">${text}</span></button>`).join("")}</div>`);
  const form = shadow("now-record-form-section-column-layout", "", `${field("number", "Number", "INC0009009")}${field("state", "State", "New")}`);
  return `<!doctype html><html><body>
    <div style="display:none">${tabs("Overview")}</div>
    ${shadow("sn-record-page", "", `${tabs("Overview")}<div id="panel">${summaryTag ? shadow(summaryTag, "", field("priority", "Priority", "OVERVIEW ONLY")) : field("priority", "Priority", "OVERVIEW ONLY")}</div>`)}
    <script>
      window.clicks = [];
      const page = document.querySelector("sn-record-page").shadowRoot;
      const tabs = page.querySelector("now-tabs").shadowRoot.querySelectorAll("[role=tab]");
      document.addEventListener("click", (event) => window.clicks.push(event.composedPath()[0].textContent), true);
      tabs[1].addEventListener("click", () => {
        tabs[0].removeAttribute("aria-selected");
        tabs[1].setAttribute("aria-selected", "true");
        page.querySelector("#panel").replaceChildren();
        setTimeout(() => page.querySelector("#panel").setHTMLUnsafe(${JSON.stringify(form)}), 300);
      });
    </script></body></html>`;
}

const tabStrip = (titles: string[], selected: string) =>
  `<div role="tablist">${titles.map((text) => `<button role="tab" aria-selected="${text === selected}">${text}</button>`).join("")}</div>`;
/** A custom form under its own tabs, next to a side panel that happens to have a Details tab. */
export const sidePanel = `<!doctype html><html><body><div style="display:flex">
  <div style="width:300px">${tabStrip(["Summary", "Details"], "Summary")}<p>Asset summary</p></div>
  <div style="width:600px">${tabStrip(["Form", "Notes"], "Form")}${shadow("sn-custom-form", "", shadow("sn-record-input-connected", 'name="number"', `${label("Number")}<input value="CUST1">`))}</div>
</div></body></html>`;

export const VIRTUAL_PATH = `/now/sow/record/incident/${"1".repeat(32)}`;
/** Removes entries from the page once scrolled past, as long lists often do. States no total. */
export const virtualActivity = `<!doctype html><html><body>
  ${shadow("now-record-form-section-column-layout", "", shadow("sn-record-input-connected", 'name="number"', `${label("Number")}<input value="INC-VIRTUAL">`))}
  ${shadow("now-activity-stream-connected", "", '<div id="pane" style="height:300px;overflow-y:auto"><div class="activities-container" style="position:relative;height:3000px"></div></div>')}
  <script>
    const root = document.querySelector("now-activity-stream-connected").shadowRoot;
    const pane = root.querySelector("#pane"), list = root.querySelector(".activities-container");
    const draw = () => {
      const first = Math.floor(pane.scrollTop / 100);
      list.replaceChildren(...Array.from({ length: Math.min(4, 30 - first) }, (_, i) => {
        const n = first + i, tile = document.createElement("journal-tile");
        tile.style.cssText = "display:block;position:absolute;height:100px;top:" + n * 100 + "px";
        // Neighbours share a time and two posts are identical, so neither can be told apart by time alone.
        const day = String(28 - Math.floor(n / 2)).padStart(2, "0");
        tile.innerHTML = '<article class="sn-as-card"><span class="title-text">Abel</span><div class="sn-as-card-header-bottom"><span class="meta">Work notes</span><time>2026-02-' + day + ' 10:00:00</time></div><div class="sn-as-card-body-journal">' + (n === 10 || n === 11 ? "Same text" : "Entry " + (30 - n)) + '</div></article>';
        return tile;
      }));
    };
    pane.addEventListener("scroll", () => setTimeout(draw, 20));
    draw();
  </script></body></html>`;

const DRAFT_PATH = "/now/sow/record/incident/-1_uid_1";
const staticForm = (fields: [string, string][]) =>
  shadow("now-record-form-section-column-layout", 'style="display:block"', fields.map(([name, value]) => shadow("sn-record-input-connected", `name="${name}"`, `${label(name)}<input value="${value}">`)).join(""));
/** A record that has not been saved. Every one opened at this address looks the same to the page. */
export const draft = { path: DRAFT_PATH, html: `<!doctype html><html><body>${staticForm([["short_description", "Mail to someone@example.com"]])}</body></html>` };

const file = (name: string, id: string) => `<a href="/sys_attachment.do?sys_id=${id.repeat(32)}">${name}</a>`;
/** The record of WORKSPACE_PATH with its files, next to others that are not its own. */
export const attachments = (withOtherForm: boolean) => `<!doctype html><html><body>
  <section>${staticForm([["number", "INC1"]])}<aside>${file("own.log", "1")}</aside><x-card table="sys_attachment" sys-id="${"2".repeat(32)}">${file("card.log", "2")}</x-card></section>
  <x-related table="problem" sys-id="${HIDDEN_ID}">${file("related.log", "3")}</x-related>
  <section>${withOtherForm ? staticForm([["cause", "x"]]) : ""}${file("second.log", "4")}</section></body></html>`;
/** Leaves space for entries it does not hold, with nothing to scroll them into view by. */
export const unscrollable = `<!doctype html><html><body>${staticForm([["number", "INC1"]])}
  ${shadow("now-activity-stream-connected", 'style="display:block"', '<div class="activities-container" style="height:3000px"><journal-tile style="display:block;height:60px"><article class="sn-as-card"><div class="sn-as-card-header-bottom"><span class="meta">Work notes</span><time>2026-01-01 10:00:00</time></div><div class="sn-as-card-body-journal">x</div></article></journal-tile></div>')}</body></html>`;
