import { card, type CardOptions, field, form, reference, section, select, stream, SYS_ID, tabs, text } from "../fixtures/pages.ts";

/** Records for the README. Everyone and everything in them is made up, with addresses and numbers reserved for examples. */

const area = (key: string, label: string, value: string) => field(key, label, `<textarea id="${key}">${value}</textarea>`);

interface Demo {
  table: string;
  caption: string;
  number: string;
  caller: [label: string, name: string];
  priority: string;
  group: string;
  assignee: string;
  title: string;
  description: string;
  opened: string;
  resolved?: string;
  more?: string;
  /** Newest first, as the page has them. */
  activity: CardOptions[];
}
function page({ table, caption, number, caller, priority, group, assignee, title, description, opened, resolved = "", more = "", activity }: Demo): string {
  const key = (name: string) => `${table}.${name}`;
  return form(
    table, caption, number,
    section(caption, [
      text(key("number"), "Number", number),
      reference(key("caller_id"), caller[0], caller[1]),
      reference(key("cmdb_ci"), "Configuration item", "vpn-gw-02"),
      select(key("state"), "State", [["2", "In Progress"], ["6", "Resolved"]], resolved ? "6" : "2"),
      select(key("priority"), "Priority", [["1", "1 - Critical"], ["2", "2 - High"], ["3", "3 - Moderate"]], priority),
      reference(key("assignment_group"), "Assignment group", group),
      reference(key("assigned_to"), "Assigned to", assignee),
      text(key("opened_at"), "Opened", opened),
      ...(resolved ? [text(key("resolved_at"), "Resolved", resolved)] : []),
      text(key("short_description"), "Short description", title),
      area(key("description"), "Description", description),
      more,
    ].join("")) + tabs({ caption: "Notes" }) + section("Notes", stream(activity.map(card).join("")), "display:none"),
    // One each, or a collection would take them for the same record.
  ).replaceAll(SYS_ID, number.toLowerCase().padEnd(32, "0"));
}

const note = (time: string, author: string, body: string): CardOptions => ({ time, author, body, label: "Work notes" });
const comment = (time: string, author: string, body: string): CardOptions => ({ time, author, body });
const change = (time: string, author: string, ...changes: [string, string][]): CardOptions => ({ time, author, changes, label: "Field changes" });
const was = (now: string, before: string) => `${now} <span>was</span> ${before}`;

const DAY = "2026-11-18";
const outage: Demo = {
  table: "incident", caption: "Incident", number: "INC0012345", caller: ["Caller", "Priya Nair"], priority: "1", group: "Network Operations", assignee: "Tomas Berg",
  title: "VPN sign-in fails for the Leeds office",
  description: "Nobody in Leeds can sign in to the VPN since 09:10. The client says &quot;Authentication failed&quot;.\nContact: priya.nair@example.com or +44 20 7946 0123.",
  opened: `${DAY} 09:14:00`, resolved: `${DAY} 12:32:00`,
  more: text("incident.category", "Category", "Network") + text("incident.impact", "Impact", "1 - High") + text("incident.location", "Location", "Leeds"),
  activity: [
    comment(`${DAY} 12:35:00`, "Priya Nair", "Confirmed, everyone here is back on the VPN. Thank you!"),
    note(`${DAY} 12:30:00`, "Tomas Berg", "Installed the renewed certificate on vpn-gw-02 (10.20.4.17) and restarted the service. Sign-in works again from Leeds."),
    comment(`${DAY} 10:03:00`, "Tomas Berg", "We have found the cause and are working on a fix. The next update is at 12:30."),
    note(`${DAY} 09:41:00`, "Tomas Berg", "The firewall rejects every sign-in from 10.20.4.17. The certificate on the gateway expired at 09:10."),
    change(`${DAY} 09:26:00`, "Maya Chen", ["Priority", was("1 - Critical", "2 - High")]),
    change(`${DAY} 09:22:00`, "Maya Chen", ["Assignment group", was("Network Operations", "Service Desk")], ["Assigned to", "Tomas Berg"]),
    comment(`${DAY} 09:17:00`, "Maya Chen", "Thanks for reporting this. Is anyone in Leeds still connected?"),
  ],
};
const second: Demo = {
  table: "incident", caption: "Incident", number: "INC0012351", caller: ["Caller", "Oliver Grant"], priority: "3", group: "Network Operations", assignee: "Tomas Berg",
  title: "Shared drives unreachable from home", description: "The mapped drives have been gone since this morning.", opened: `${DAY} 09:31:00`,
  activity: [note(`${DAY} 10:10:00`, "Maya Chen", "Same cause as INC0012345: no VPN, so no drives.")],
};
const cause: Demo = {
  table: "problem", caption: "Problem", number: "PRB0040021", caller: ["Opened by", "Maya Chen"], priority: "2", group: "Network Operations", assignee: "Aiko Mori",
  title: "Gateway certificates expire without a warning", description: "Certificates on the VPN gateways are not in the renewal calendar.", opened: `${DAY} 13:05:00`,
  activity: [note(`${DAY} 14:20:00`, "Aiko Mori", "None of the four gateways is monitored for expiry. Adding them this week.")],
};

export const demo: Record<string, string> = { "/incident.do": page(outage), "/incident2.do": page(second), "/problem.do": page(cause) };
/** What the customer adds later, to show what is new since an export. */
export const followUp = card(comment(`${DAY} 15:10:00`, "Priya Nair", "It is happening again for two people on the third floor."));
