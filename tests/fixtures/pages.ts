/**
 * Mock classic forms, reproducing the ids and classes the classic form uses. They stand in for a
 * live instance, so when a real page behaves differently, add its markup here first.
 */

import { draft, longIncident, overview, OVERVIEW_PATH, variantForm, VIRTUAL_PATH, virtualActivity, workspace, WORKSPACE_PATH } from "./workspace.ts";

export const SYS_ID = "0123456789abcdef0123456789abcdef";
const OTHER_ID = "f".repeat(32);

interface FieldOptions {
  type?: string;
  /** Style of the field's container, for UI policies. */
  style?: string;
}

export const field = (key: string, label: string, control: string, { type = "string", style = "" }: FieldOptions = {}) => `
  <div id="element.${key}" class="form-group" style="${style}">
    <div id="label.${key}" type="${type}" class="label_left"><label for="${key}"><span class="required-marker"></span><span class="label-text">${label}</span></label></div>
    <div class="form-field input_controls">${control}</div>
  </div>`;

export const text = (key: string, label: string, value: string, options?: FieldOptions) =>
  field(key, label, `<input id="${key}" name="${key}" value="${value}">`, options);

export const reference = (key: string, label: string, value: string) =>
  field(
    key,
    label,
    `<input type="hidden" id="${key}" value="${value ? OTHER_ID : ""}"><input id="sys_display.${key}" value="${value}"><button type="button">Lookup</button>`,
    { type: "reference" },
  );

export const select = (key: string, label: string, options: [string, string][], selected: string) =>
  field(
    key,
    label,
    `<select id="${key}"><option value="">-- None --</option>${options.map(([v, l]) => `<option value="${v}"${v === selected ? " selected" : ""}>${l}</option>`).join("")}</select>`,
    { type: "choice" },
  );

export interface CardOptions {
  author?: string;
  label?: string;
  time?: string;
  body?: string;
  changes?: [string, string][];
  style?: string;
  extra?: string;
}

export const card = ({ author = "Abel Tuter", label = "Additional comments", time = "", body = "", changes, style = "", extra = "" }: CardOptions) => `
  <li class="h-card h-card_md h-card_comments" style="${style}"><div role="group">
    <div class="sn-card-component sn-card-component_first sn-card-component_meta"><span class="sn-card-component-createdby">${author}</span></div>
    <div class="sn-card-component sn-card-component_first sn-card-component_meta"><span class="sn-card-component-time"><span>${label}</span><span> • </span><div class="date-calendar">${time}</div><div class="date-timeago" style="display:none">3d ago</div></span></div>
    ${body && `<div class="sn-card-component sn-card-component_summary"><span class="sn-widget-textblock-body sn-widget-textblock-body_formatted">${body}</span></div>`}
    ${changes ? `<div class="sn-card-component sn-card-component_records"><ul class="sn-widget-list sn-widget-list-table">${changes.map(([f, c]) => `<li><span class="sn-widget-list-table-cell">${f}</span><span class="sn-widget-list-table-cell">${c}</span></li>`).join("")}</ul></div>` : ""}
    ${extra}<div class="sn-card-component_accent-bar"></div></div></li>`;

export const stream = (cards: string, { header = "", footer = "" } = {}) => `
  <div class="activity-stream">${header}
    <ul class="h-card-wrapper activities-form" id="sn_form_inline_stream_entries">${cards}</ul>
  ${footer}</div>`;

export const section = (caption: string, content: string, style = "") =>
  `<span class="tabs2_section" tab_caption="${caption}" style="${style}"><div class="section">${content}</div></span>`;

export const tabs = (...captions: { caption: string; style?: string }[]) =>
  `<div id="tabs2_section">${captions.map(({ caption, style = "" }) => `<h2 class="tab_header" style="${style}"><span class="tabs2_tab"><span class="tab_caption_text">${caption.replaceAll(" ", "&nbsp;")}</span></span></h2>`).join("")}</div>`;

export const form = (table: string, caption: string, number: string, content: string, hidden = "") => `<!doctype html>
  <html><head><style>.sn-widget-textblock-body{white-space:pre-wrap}</style></head><body>
  <h1 class="navbar-title"><div class="navbar-title-caption">${caption}</div><div class="navbar-title-display-value">${number}</div></h1>
  <form id="${table}.do" name="${table}.do">
    <input type="hidden" id="sys_target" name="sys_target" value="${table}">
    <input type="hidden" id="sys_uniqueValue" name="sys_uniqueValue" value="${SYS_ID}">
    <input type="hidden" id="sys_displayValue" name="sys_displayValue" value="${number}">
    ${hidden}${content}
  </form></body></html>`;

const JOURNALS = (table: string) =>
  field(`${table}.comments`, "Additional comments (Customer visible)", `<textarea id="${table}.comments">unsent draft</textarea>`, { type: "journal_input" }) +
  field(`${table}.work_notes`, "Work notes", `<textarea id="${table}.work_notes"></textarea>`, { type: "journal_input" });

export const incident = form(
  "incident",
  "Incident",
  "INC0010001",
  section(
    "Incident",
    field("incident.number", "Number", `<input type="hidden" id="incident.number" value="INC0010001"><input id="sys_readonly.incident.number" readonly value="INC0010001">`) +
      reference("incident.caller_id", "Caller", "Abel Tuter") +
      text("incident.caller_id.email", "Email", "abel@example.com", { type: "email" }) +
      select("incident.state", "State", [["1", "New"], ["2", "In Progress"]], "2") +
      select("incident.contact_type", "Channel", [["phone", "Phone"]], "") +
      text("incident.short_description", "Short description", "Email &lt;down&gt;") +
      field("incident.description", "Description", `<textarea id="incident.description">Line one\n# Not a heading\n\nLine three</textarea>`) +
      text("incident.secret_policy", "Hidden by policy", "do not export", { style: "display:none" }) +
      text("incident.reserved", "Hidden but keeps its space", "do not export", { style: "visibility:hidden" }) +
      field("incident.token", "Token", `<input type="password" id="incident.token" value="hunter2">`, { type: "password2" }),
  ) +
    tabs({ caption: "Notes" }, { caption: "Closure Information" }, { caption: "Removed Tab", style: "display:none" }) +
    section(
      "Notes",
      field(
        "incident.watch_list",
        "Watch list",
        `<input type="hidden" id="incident.watch_list" value="${OTHER_ID},${SYS_ID}"><select id="select_0incident.watch_list" multiple><option value="${OTHER_ID}">Beth Anglin</option><option value="${SYS_ID}">Fred Luddy</option></select><p id="incident.watch_list_nonedit">Beth Anglin</p>`,
        { type: "glide_list" },
      ) +
        JOURNALS("incident") +
        stream(
          card({ author: "System Administrator", label: "Work notes", time: "2026-03-04 11:00:00", body: "Restarted <b>exchange</b>.\nStill failing." }) +
            card({ time: "2026-03-04 10:00:00", body: "Any news?" }) +
            card({ author: "System", label: "Field changes", time: "2026-03-03 09:00:00", changes: [["State", "In Progress <span>was</span> New"]] }),
        ),
      "display:none",
    ) +
    section(
      "Closure Information",
      field("incident.knowledge", "Knowledge", `<input type="hidden" id="incident.knowledge" value="true"><input type="checkbox" id="ni.incident.knowledge" checked>`, { type: "boolean" }) +
        field(
          "incident.duration",
          "Duration",
          `<input type="hidden" id="incident.duration"><input id="ni.incident.durationdur_day" value="1"><input id="ni.incident.durationdur_hour" value="02"><input id="ni.incident.durationdur_min" value="00"><input id="ni.incident.durationdur_sec" value="00">`,
          { type: "glide_duration" },
        ),
      "display:none",
    ) +
    section("Removed Tab", text("incident.removed", "On removed tab", "do not export"), "display:none"),
);

export const requestedItem = form(
  "sc_req_item",
  "Requested Item",
  "RITM0010001",
  `<ul id="header_attachment_list"><li id="header_attachment_list_label">Manage Attachments (4):</li>${[["error.log", " 12 KB"], ["Screen shot 1.png", ""], ["[URGENT] logs.txt", ""], ["syslog", " 3 MB"]]
    .map(([name, size], i) => `<li><span><a href="sys_attachment.do?sys_id=${String(i).repeat(32)}">${name}</a><a href="sys_attachment.do?sys_id=${String(i).repeat(32)}&view=true">[view]</a>${size}</span></li>`)
    .join("")}</ul>` +
  reference("sc_req_item.cat_item", "Item", "Standard Laptop") +
    field(
      "sc_req_item.price",
      "Price",
      `<input type="hidden" id="sc_req_item.price" value="USD;1500"><select id="sc_req_item.price.currency"><option value="USD">USD</option></select><input id="sc_req_item.price.display" value="1,500.00">`,
      { type: "price" },
    ) +
    `<div id="element.ni.VE${SYS_ID}" class="form-group"><label for="ni.VE${SYS_ID}">Additional software</label><div class="form-field"><textarea id="ni.VE${SYS_ID}">Photoshop</textarea></div></div>
     <div id="element.ni.VE${OTHER_ID}" class="form-group"><label>Size</label><div class="form-field"><label><input type="radio" name="s" value="s">Small</label><label><input type="radio" name="s" value="l" checked>Large</label></div></div>` +
    JOURNALS("sc_req_item") +
    stream(card({ time: "04/03/2026 10:00", body: "Please hurry" })),
);

export const customTable = form(
  "u_facility_ticket",
  "Facility Ticket",
  "FAC001",
  text("u_facility_ticket.u_room", "Room", "4B") +
    field("u_facility_ticket.u_details", "Details", `<textarea id="u_facility_ticket.u_details" style="display:none">&lt;p&gt;First&lt;/p&gt;&lt;ul&gt;&lt;li&gt;one&lt;/li&gt;&lt;li&gt;two&lt;/li&gt;&lt;/ul&gt;</textarea>`, { type: "html" }) +
    field("u_facility_ticket.u_owner", "Owner", `<input id="u_facility_ticket.u_owner" value="${OTHER_ID}">`),
);

const plain = (table: string, caption: string, number: string) =>
  form(table, caption, number, text(`${table}.number`, "Number", number) + JOURNALS(table) + stream(card({ time: "2026-01-01 08:00:00", body: "Hello" })));

/** The Next Experience shell keeps the classic form in a frame inside a shadow root. */
export const shell = `<!doctype html><html><body><macroponent-shell></macroponent-shell><script>
  const root = document.querySelector("macroponent-shell").attachShadow({ mode: "open" });
  setTimeout(() => { root.innerHTML = '<iframe id="gsft_main" style="width:900px;height:600px" src="/incident.do?sys_id=${SYS_ID}"></iframe>'; }, 600);
</script></body></html>`;

export const pages: Record<string, string> = {
  "/incident.do": incident,
  "/sc_req_item.do": requestedItem,
  "/u_facility_ticket.do": customTable,
  "/problem.do": plain("problem", "Problem", "PRB001"),
  "/change_request.do": plain("change_request", "Change Request", "CHG001"),
  "/now/nav/ui/classic/params/target/incident.do": shell,
  "/now/sow/record/incident/1": "<!doctype html><p>Overview tab, no form</p>",
  [WORKSPACE_PATH]: workspace(longIncident),
  [OVERVIEW_PATH]: overview(),
  "/now/sow/summary/record/incident/1": overview("Details", "now-record-form-section-connected"),
  "/two-frames": `<!doctype html><iframe src="${OVERVIEW_PATH}"></iframe><iframe src="${OVERVIEW_PATH}"></iframe>`,
  "/hidden-frame": `<!doctype html><iframe style="display:none" src="${OVERVIEW_PATH}"></iframe><iframe src="${OVERVIEW_PATH}"></iframe>`,
  [VIRTUAL_PATH]: virtualActivity,
  [draft.path]: draft.html,
  [`/now/sow/record/incident/${"c".repeat(32)}`]: variantForm({ mode: "closed" }),
  [`/now/sow/record/incident/${"d".repeat(32)}`]: `<!doctype html><title>INC-SECRET</title><macroponent-${OTHER_ID} table="u_secret"><template shadowrootmode="closed"><div>secret text<sn-overview name="secret_field"><template shadowrootmode="open"><input value="secret value"></template></sn-overview></div></template></macroponent-${OTHER_ID}>`,
  "/incident_list.do": '<!doctype html><form id="incident_list.do"><table><tr><td>INC1</td></tr></table></form>',
};
