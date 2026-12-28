import { defineEntityModule, type EntityDef } from "@fathom/core";

export const incidentEntity: EntityDef = {
  type: "incident",
  table: "incident",
  label: "Incident",
  labelPlural: "Incidents",
  titleField: "title",
  area: "incidents",
  route: "/incidents",
  sort: { column: "detected_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Incident", required: true, list: true },
    { name: "detected_at", type: "date", label: "Detected", required: true, list: true },
    {
      name: "severity",
      type: "enum",
      label: "Severity",
      options: ["low", "medium", "high", "critical"],
      list: true,
      default: "low",
    },
    {
      name: "category",
      type: "enum",
      label: "Category",
      options: ["malware", "phishing", "data_leak", "availability", "access", "physical", "other"],
      minExperience: "standard",
    },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["new", "investigating", "contained", "resolved", "closed"],
      list: true,
      default: "new",
    },
    { name: "handler_id", type: "user", label: "Handler", list: true },
    { name: "description", type: "longtext", label: "What happened" },
    { name: "impact", type: "longtext", label: "Impact", minExperience: "standard" },
    { name: "root_cause", type: "longtext", label: "Root cause", minExperience: "standard" },
    {
      name: "lessons_learned",
      type: "longtext",
      label: "Lessons learned (A.5.27)",
      minExperience: "standard",
    },
    {
      name: "reportable",
      type: "bool",
      label: "Significant incident (NIS2 reporting)",
      minExperience: "expert",
    },
    { name: "early_warning_at", type: "date", label: "Early warning sent (24 h)", minExperience: "expert" },
    { name: "notified_at", type: "date", label: "Notification sent (72 h)", minExperience: "expert" },
    {
      name: "final_report_at",
      type: "date",
      label: "Final report sent (1 month)",
      help: "NIS2 Art. 23(4)(d): no later than one month after the notification (a progress report if the incident is still ongoing).",
      minExperience: "expert",
      addedIn: "0002_final_report",
    },
    {
      name: "source",
      type: "text",
      label: "Reported by",
      help: "The system that recorded it, such as Watchkeeper for an outage.",
      minExperience: "standard",
      addedIn: "0003_source",
    },
    {
      name: "source_url",
      type: "text",
      label: "Link to the source",
      minExperience: "standard",
      addedIn: "0003_source",
    },
    {
      name: "source_ref",
      type: "text",
      label: "Reference in the source",
      minExperience: "expert",
      addedIn: "0003_source",
    },
    {
      name: "timeline",
      type: "longtext",
      label: "Timeline",
      help: "What happened when, as the reporting system recorded it.",
      minExperience: "standard",
      addedIn: "0003_source",
    },
  ],
};

export const incidentsModule = defineEntityModule({
  id: "incidents",
  version: "0.1.0",
  displayName: "Incidents",
  description:
    "Security incident log, classification, NIS2 reporting deadlines and lessons learned (A.5.24–5.28).",
  category: "operations",
  area: "incidents",
  entities: [incidentEntity],
  async nextActions(ctx) {
    const out = [];
    // The final report is due whether or not the incident is closed.
    for (const i of await ctx.store.table("incident").list({ reportable: true }))
      if (i.notified_at && !i.final_report_at)
        out.push({
          id: `inc:${i.id}:final`,
          title: `NIS2 final report due for “${String(i.title)}”`,
          detail: `Deadline ${new Date(Date.parse(String(i.notified_at)) + 30 * 864e5).toISOString().slice(0, 10)}`,
          priority: Date.parse(String(i.notified_at)) + 30 * 864e5 - Date.now() < 7 * 864e5 ? 92 : 70,
          href: `/incidents/${i.id}`,
          module: "incidents",
        });
    for (const i of await ctx.store
      .table("incident")
      .list({ status: { in: ["new", "investigating", "contained"] } })) {
      const detected = Date.parse(String(i.detected_at));
      if (i.reportable && !i.early_warning_at)
        out.push({
          id: `inc:${i.id}:ew`,
          title: `NIS2 early warning due for “${String(i.title)}”`,
          detail: `Deadline ${new Date(detected + 24 * 36e5).toISOString().slice(0, 16).replace("T", " ")}`,
          priority: 98,
          href: `/incidents/${i.id}`,
          module: "incidents",
        });
      else if (i.reportable && !i.notified_at)
        out.push({
          id: `inc:${i.id}:n`,
          title: `NIS2 notification due for “${String(i.title)}”`,
          detail: `Deadline ${new Date(detected + 72 * 36e5).toISOString().slice(0, 16).replace("T", " ")}`,
          priority: 96,
          href: `/incidents/${i.id}`,
          module: "incidents",
        });
      else
        out.push({
          id: `inc:${i.id}`,
          title: `Handle incident: ${String(i.title)}`,
          detail: `Severity ${String(i.severity)}`,
          priority: i.severity === "critical" ? 95 : i.severity === "high" ? 85 : 66,
          href: `/incidents/${i.id}`,
          module: "incidents",
        });
    }
    return out;
  },
  async metrics(ctx) {
    const open = await ctx.store
      .table("incident")
      .count({ status: { in: ["new", "investigating", "contained"] } });
    return [
      {
        key: "incidents.open",
        label: "Open incidents",
        value: open,
        tone: open ? "warn" : "ok",
        href: "/incidents",
      },
    ];
  },
  async reviewInputs(ctx) {
    const rows = await ctx.store.table("incident").list();
    const year = Date.now() - 365 * 864e5;
    const recent = rows.filter((r) => Date.parse(String(r.detected_at)) > year);
    return [
      {
        key: "d_incidents",
        title: "Incidents in the last 12 months",
        items: [
          { label: "Total", value: recent.length },
          {
            label: "High / critical",
            value: recent.filter((r) => r.severity === "high" || r.severity === "critical").length,
          },
          {
            label: "Still open",
            value: recent.filter((r) => !["resolved", "closed"].includes(String(r.status))).length,
          },
        ],
      },
    ];
  },
});
export default incidentsModule;
