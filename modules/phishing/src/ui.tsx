import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Link,
  Menu,
  MenuItem,
  Modal,
  PageHeader,
  Select,
  Spinner,
  Stat,
  Table,
  Textarea,
  formatDate,
  useApi,
  useCan,
  useLocation,
  useMutateOp,
  useOp,
  useUsers,
} from "@fathom/ui";
import type { Audience } from "./index.js";
import { EXAMPLES, type Language } from "./examples.js";
import { MailEditor, StyledMail } from "./editor.js";
import { layOut, parseHtml, textOf, textsOf } from "./html.js";
import { fillMail, marked, paragraphs, type MailText, type Sign } from "./message.js";

interface Totals {
  people: number;
  sent: number;
  clicked: number;
  reported: number;
  failed: number;
}
interface Round {
  id: string;
  title: string;
  status: "draft" | "running" | "finished";
  startedAt: string | null;
  finishedAt: string | null;
  totals: Totals | null;
}
interface RoundDetail extends Round, MailText {
  language: Language;
  fromAddress: string | null;
  sender: string;
  company: string;
  audience: Audience;
  spreadDays: number;
  trainingId: string | null;
  totals: Totals;
  lastSendAt: string | null;
  error: string | null;
}
interface Revealed extends MailText {
  language: Language;
  from: string;
}

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const TONE = { draft: "neutral", running: "blue", finished: "green" } as const;

// ---------------------------------------------------------------------------------------------- the mail
/** A mail as people see it. With `signs`, what should have made them stop is marked and explained. */
function MailView({
  from,
  mail,
  signs = [],
  onLink,
}: {
  from: string;
  mail: { subject: string; body: string; html: string | null };
  signs?: Sign[];
  onLink?: () => void;
}) {
  const { t } = useTranslation();
  const mark = (text: string) =>
    marked(text, signs).map((x, i) =>
      x.sign === null ? (
        x.text
      ) : (
        <mark
          key={i}
          className="rounded bg-amber-200 px-0.5 text-amber-950 dark:bg-amber-300"
          title={signs[x.sign]!.why}
        >
          {x.text}
          <sup className="ml-0.5 font-bold">{x.sign + 1}</sup>
        </mark>
      ),
    );
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b border-line bg-subtle px-4 py-3 text-sm">
        <dt className="text-ink-faint">{t("phishing.from")}</dt>
        <dd className="min-w-0 break-words">{mark(from)}</dd>
        <dt className="text-ink-faint">{t("phishing.subject")}</dt>
        <dd className="min-w-0 break-words font-medium">{mark(mail.subject)}</dd>
      </dl>
      {mail.html !== null ? (
        <StyledMail html={mail.html} signs={signs} onLink={onLink} />
      ) : (
        <div className="space-y-3 px-4 py-4 text-sm leading-relaxed">
          {paragraphs(mail.body).map((p, i) => (
            <p key={i} className="whitespace-pre-line break-words">
              {p.map((x, n) =>
                !x.link ? (
                  <span key={n}>{mark(x.text)}</span>
                ) : onLink ? (
                  <button
                    key={n}
                    type="button"
                    className="text-blue-700 underline dark:text-blue-300"
                    onClick={onLink}
                  >
                    {x.text}
                  </button>
                ) : (
                  <span key={n} className="text-blue-700 underline dark:text-blue-300">
                    {mark(x.text)}
                  </span>
                ),
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function SignList({ signs }: { signs: Sign[] }) {
  return (
    <ol className="space-y-2">
      {signs.map((s, i) => (
        <li key={i} className="flex gap-3 text-sm">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-200 text-xs font-bold text-amber-950">
            {i + 1}
          </span>
          <span>
            {s.quote && <strong className="font-semibold">“{s.quote}” </strong>}
            {s.why}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------------------------- rounds
function Share({ n, of, tone }: { n: number; of: number; tone: "bad" | "ok" }) {
  return (
    <div className="flex items-center gap-2 sm:min-w-32">
      <div className="hidden h-2 flex-1 overflow-hidden rounded-full bg-subtle sm:block" aria-hidden>
        <div
          className={`h-full rounded-full ${tone === "bad" ? "bg-amber-500" : "bg-emerald-600"}`}
          style={{ width: `${pct(n, of)}%` }}
        />
      </div>
      <span className="tabular-nums sm:w-10 sm:text-right">{pct(n, of)}%</span>
    </div>
  );
}

function RoundsPage() {
  const { t } = useTranslation();
  const can = useCan();
  const demo = useApi().runtime === "local";
  const list = useOp<Round[]>("phishing.list");
  const admin = can("admin.phishing");
  const start = (
    <Link href="/phishing/new">
      <Button variant="primary">{t("phishing.new")}</Button>
    </Link>
  );
  if (list.error) return <ErrorBox error={list.error} />;
  if (!list.data) return <Spinner />;
  return (
    <div>
      <PageHeader
        title={t("nav.phishing")}
        subtitle={t("phishing.subtitle")}
        actions={
          <>
            {demo && (
              <Link href="/phishing/inbox">
                <Button>{t("phishing.inbox")}</Button>
              </Link>
            )}
            {admin && list.data.length > 0 && start}
          </>
        }
      />
      {!list.data.length ? (
        <EmptyState title={t("phishing.empty")} action={admin ? start : undefined}>
          {t(admin ? "phishing.emptyAdmin" : "phishing.emptyOthers")}
        </EmptyState>
      ) : (
        <Card padded={false}>
          <Table
            head={[t("phishing.round"), t("phishing.sent"), t("phishing.clicked"), t("phishing.reported")]}
          >
            {list.data.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5">
                  {can("phishing.results") ? (
                    <Link
                      href={`/phishing/${r.id}`}
                      className="font-medium text-accent-700 hover:underline dark:text-accent-300"
                    >
                      {r.title}
                    </Link>
                  ) : (
                    <span className="font-medium">{r.title}</span>
                  )}
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-faint">
                    {r.status !== "finished" && (
                      <Badge tone={TONE[r.status]}>{t(`phishing.status_${r.status}`)}</Badge>
                    )}
                    {r.startedAt && formatDate(r.startedAt)}
                  </div>
                </td>
                {r.totals && r.status !== "draft" ? (
                  <>
                    <td className="px-3 py-2.5 tabular-nums">
                      {r.totals.sent === r.totals.people
                        ? r.totals.sent
                        : t("phishing.ofPeople", { n: r.totals.sent, of: r.totals.people })}
                    </td>
                    <td className="px-3 py-2.5">
                      <Share n={r.totals.clicked} of={r.totals.sent} tone="bad" />
                    </td>
                    <td className="px-3 py-2.5">
                      <Share n={r.totals.reported} of={r.totals.sent} tone="ok" />
                    </td>
                  </>
                ) : (
                  <td colSpan={3} className="px-3 py-2.5 text-ink-faint">
                    {t(r.status === "draft" ? "phishing.notStarted" : "phishing.tooFew")}
                  </td>
                )}
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <p className="mt-3 text-xs text-ink-faint">{t("phishing.counting")}</p>
    </div>
  );
}

function RoundPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const r = useOp<RoundDetail>("phishing.get", { id });
  if (r.error) return <ErrorBox error={r.error} />;
  if (!r.data) return <Spinner label={t("common.loading")} />;
  return r.data.status === "draft" ? <Editor key={id} round={r.data} /> : <Results round={r.data} />;
}

// ---------------------------------------------------------------------------------------------- editor
interface Draft extends MailText {
  title: string;
  language: Language;
  fromAddress: string;
  audience: Audience;
  spreadDays: number;
  html: string;
  /** The plain text is the administrator's own, not written from the styled mail. */
  ownText: boolean;
}
const LEVEL = { easy: "green", medium: "blue", hard: "amber" } as const;
const ROLE_IDS = ["admin", "isms_manager", "contributor", "auditor", "viewer"];

function Editor({ round }: { round?: RoundDetail }) {
  const { t, i18n } = useTranslation();
  const demo = useApi().runtime === "local";
  const [, navigate] = useLocation();
  const setup = useOp<{ mail: boolean; address: boolean; sender: string; company: string }>("phishing.setup");
  const users = useUsers();
  const [v, setV] = useState<Draft | null>(
    round
      ? {
          title: round.title,
          language: round.language,
          fromName: round.fromName,
          fromAddress: round.fromAddress ?? "",
          subject: round.subject,
          body: round.body,
          html: round.html ?? layOut(round.body, "simple"),
          ownText: round.html !== null && round.body !== textOf(parseHtml(round.html).nodes),
          signs: round.signs,
          audience: round.audience,
          spreadDays: round.spreadDays,
        }
      : null,
  );
  const [changed, setChanged] = useState(!round);
  const [confirming, setConfirming] = useState(false);
  const [plain, setPlain] = useState(false);
  const [language, setLanguage] = useState<Language>(i18n.language === "da" ? "da" : "en");
  const save = useMutateOp<{ id: string }>("phishing.save", {
    onSuccess: (r) => {
      setChanged(false);
      if (!round) navigate(`/phishing/${r.id}`);
    },
  });
  const start = useMutateOp("phishing.start");
  const remove = useMutateOp("phishing.delete", { onSuccess: () => navigate("/phishing") });
  const test = useMutateOp<{ to: string }>("phishing.test", { invalidate: false });
  const active = useMemo(() => (users.data ?? []).filter((u) => u.active), [users.data]);

  if (!setup.data) return setup.error ? <ErrorBox error={setup.error} /> : <Spinner />;
  const crumbs = <Link href="/phishing">{t("nav.phishing")}</Link>;

  // First: which mail.
  if (!v)
    return (
      <div className="max-w-3xl">
        <PageHeader
          title={t("phishing.choose")}
          subtitle={t("phishing.chooseHelp")}
          crumbs={crumbs}
          actions={
            <Select
              aria-label={t("phishing.language")}
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              options={[
                { value: "en", label: "English" },
                { value: "da", label: "Dansk" },
              ]}
            />
          }
        />
        <ul className="space-y-2">
          {EXAMPLES[language].map((x) => (
            <li key={x.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-left hover:border-accent-600"
                onClick={() =>
                  setV({
                    title: x.title,
                    language,
                    fromName: x.fromName,
                    fromAddress: "",
                    subject: x.subject,
                    body: x.body,
                    html: x.html!,
                    ownText: false,
                    signs: x.signs,
                    audience: { kind: "all", ids: [] },
                    spreadDays: 3,
                  })
                }
              >
                <span className="min-w-0">
                  <span className="block font-medium">{x.title}</span>
                  <span className="block truncate text-sm text-ink-muted">
                    {fillMail(x, { name: "", company: setup.data!.company }).subject}
                  </span>
                </span>
                <Badge tone={LEVEL[x.level]}>{t(`phishing.level_${x.level}`)}</Badge>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="w-full rounded-lg border border-dashed border-line px-4 py-3 text-left text-sm text-ink-muted hover:border-accent-600"
              onClick={() =>
                setV({
                  title: "",
                  language,
                  fromName: "",
                  fromAddress: "",
                  subject: "",
                  body: "",
                  html: "",
                  ownText: false,
                  signs: [{ quote: "", why: "" }],
                  audience: { kind: "all", ids: [] },
                  spreadDays: 3,
                })
              }
            >
              {t("phishing.ownMail")}
            </button>
          </li>
        </ul>
      </div>
    );

  const set = (patch: Partial<Draft>) => {
    setChanged(true);
    setV({ ...v, ...patch });
  };
  const setSign = (n: number, patch: Partial<Sign>) =>
    set({ signs: v.signs.map((s, i) => (i === n ? { ...s, ...patch } : s)) });
  const chosen =
    v.audience.kind === "all"
      ? active.length
      : active.filter((u) =>
          v.audience.kind === "people"
            ? v.audience.ids.includes(u.id)
            : u.roles.some((x) => v.audience.ids.includes(x)),
        ).length;
  const person = { name: t("phishing.exampleName"), company: setup.data.company };
  const nodes = parseHtml(v.html).nodes;
  const body = v.ownText ? v.body : textOf(nodes);
  const mail = fillMail({ ...v, body }, person);
  const from = `${mail.fromName} <${v.fromAddress || setup.data.sender}>`;
  const texts = [from, v.subject, mail.subject, ...textsOf(nodes), ...textsOf(parseHtml(mail.html!).nodes)];
  const inMail = (q: string) => !q || texts.some((x) => x.includes(q));
  const ready = setup.data.mail && setup.data.address;
  const toggle = (id: string, on: boolean) =>
    set({
      audience: {
        ...v.audience,
        ids: on ? [...v.audience.ids, id] : v.audience.ids.filter((x) => x !== id),
      },
    });

  return (
    <div>
      <PageHeader
        title={v.title || t("phishing.new")}
        crumbs={crumbs}
        actions={
          <>
            {changed ? (
              <Button
                variant="primary"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({
                    ...v,
                    body: v.ownText ? v.body : "",
                    ...(round ? { id: round.id } : {}),
                    fromAddress: v.fromAddress.trim() || null,
                    signs: v.signs.filter((s) => s.why.trim()),
                  })
                }
              >
                {t("common.save")}
              </Button>
            ) : (
              <Button variant="primary" disabled={!ready || !chosen} onClick={() => setConfirming(true)}>
                {t("phishing.start")}
              </Button>
            )}
            {round && (
              <Menu title={t("common.more")}>
                {!demo && (
                  <MenuItem
                    disabled={changed || !ready || test.isPending}
                    onClick={() => test.mutate({ id: round.id })}
                  >
                    {t("phishing.test")}
                  </MenuItem>
                )}
                <MenuItem
                  className="text-red-600"
                  onClick={() => confirm(t("phishing.deleteConfirm")) && remove.mutate({ id: round.id })}
                >
                  {t("common.delete")}
                </MenuItem>
              </Menu>
            )}
          </>
        }
      />
      <div className="space-y-3 empty:hidden">
        {!ready && (
          <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            {t("phishing.needsMail")}{" "}
            <Link href="/admin/mail" className="font-medium underline">
              {t("phishing.setUpMail")}
            </Link>
          </p>
        )}
        <ErrorBox error={save.error ?? start.error ?? remove.error ?? test.error} />
        {test.data && (
          <p role="status" className="text-sm text-emerald-700">
            {t("phishing.tested", { email: test.data.to })}
          </p>
        )}
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card title={t("phishing.who")}>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t("phishing.sendTo")}
                  htmlFor="p-who"
                  help={t("phishing.people", { count: chosen })}
                >
                  <Select
                    id="p-who"
                    value={v.audience.kind}
                    onChange={(e) => set({ audience: { kind: e.target.value as Audience["kind"], ids: [] } })}
                    options={(["all", "roles", "people"] as const).map((k) => ({
                      value: k,
                      label: t(`phishing.to_${k}`),
                    }))}
                  />
                </Field>
                <Field label={t("phishing.spread")} htmlFor="p-days" help={t("phishing.spreadHelp")}>
                  <Select
                    id="p-days"
                    value={String(v.spreadDays)}
                    onChange={(e) => set({ spreadDays: Number(e.target.value) })}
                    options={[1, 3, 5, 10].map((n) => ({
                      value: String(n),
                      label: t("phishing.days", { count: n }),
                    }))}
                  />
                </Field>
              </div>
              {v.audience.kind !== "all" && (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-line p-2 text-sm">
                  {(v.audience.kind === "roles"
                    ? ROLE_IDS.map((id) => ({ id, label: t(`phishing.role_${id}`) }))
                    : active.map((u) => ({ id: u.id, label: u.displayName }))
                  ).map((o) => (
                    <label key={o.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={v.audience.ids.includes(o.id)}
                        onChange={(e) => toggle(o.id, e.target.checked)}
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </Card>
          <Card title={t("phishing.theMail")}>
            <div className="space-y-3">
              <Field label={t("phishing.name")} help={t("phishing.nameHelp")} htmlFor="p-title">
                <Input id="p-title" value={v.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("phishing.fromName")} htmlFor="p-from">
                  <Input id="p-from" value={v.fromName} onChange={(e) => set({ fromName: e.target.value })} />
                </Field>
                <Field
                  label={t("phishing.fromAddress")}
                  help={t("phishing.fromAddressHelp")}
                  htmlFor="p-addr"
                >
                  <Input
                    id="p-addr"
                    placeholder={setup.data.sender}
                    value={v.fromAddress}
                    onChange={(e) => set({ fromAddress: e.target.value })}
                  />
                </Field>
              </div>
              <Field label={t("phishing.subject")} htmlFor="p-subject">
                <Input id="p-subject" value={v.subject} onChange={(e) => set({ subject: e.target.value })} />
              </Field>
              <div>
                <p className="mb-1 text-xs font-medium text-ink-muted">{t("phishing.text")}</p>
                <MailEditor html={v.html} body={body} ownText={v.ownText} onChange={(x) => set(x)} />
              </div>
            </div>
          </Card>
          <Card title={t("phishing.signs")}>
            <p className="mb-3 text-sm text-ink-muted">{t("phishing.signsHelp")}</p>
            <div className="space-y-3">
              {v.signs.map((s, i) => (
                <div key={i} className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-2">
                  <span className="pt-2 text-sm font-semibold text-ink-faint">{i + 1}</span>
                  <div className="space-y-1">
                    <Input
                      aria-label={t("phishing.signQuote")}
                      placeholder={t("phishing.signQuote")}
                      value={s.quote}
                      onChange={(e) => setSign(i, { quote: e.target.value })}
                    />
                    <Input
                      aria-label={t("phishing.signWhy")}
                      placeholder={t("phishing.signWhy")}
                      value={s.why}
                      onChange={(e) => setSign(i, { why: e.target.value })}
                    />
                    {!inMail(s.quote) && <p className="text-xs text-red-600">{t("phishing.signMissing")}</p>}
                  </div>
                  <Button
                    variant="ghost"
                    aria-label={t("common.remove")}
                    title={t("common.remove")}
                    onClick={() => set({ signs: v.signs.filter((_, n) => n !== i) })}
                  >
                    ✕
                  </Button>
                </div>
              ))}
              {v.signs.length < 12 && (
                <Button size="sm" onClick={() => set({ signs: [...v.signs, { quote: "", why: "" }] })}>
                  {t("phishing.addSign")}
                </Button>
              )}
            </div>
          </Card>
        </div>
        <div className="lg:sticky lg:top-4 lg:self-start">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{t("phishing.preview")}</h2>
            <Button size="sm" aria-pressed={plain} onClick={() => setPlain(!plain)}>
              {t(plain ? "phishing.showStyled" : "phishing.showPlain")}
            </Button>
          </div>
          <MailView from={from} mail={plain ? { ...mail, html: null } : mail} signs={mail.signs} />
          <p className="mt-2 text-xs text-ink-faint">{t("phishing.previewHelp")}</p>
        </div>
      </div>
      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("phishing.startTitle", { count: chosen })}
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={start.isPending}
              onClick={() => {
                setConfirming(false);
                start.mutate({ id: round!.id });
              }}
            >
              {t("phishing.start")}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm">
          <p>{t(demo ? "phishing.startDemo" : "phishing.startText")}</p>
          <p>{t("phishing.startTell")}</p>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- results
function Results({ round: r }: { round: RoundDetail }) {
  const { t } = useTranslation();
  const can = useCan();
  const [, navigate] = useLocation();
  const demo = useApi().runtime === "local";
  const n = r.totals;
  const finish = useMutateOp("phishing.finish");
  const remove = useMutateOp("phishing.delete", { onSuccess: () => navigate("/phishing") });
  const names = useMutateOp<
    {
      name: string;
      sentAt: string | null;
      clickedAt: string | null;
      reportedAt: string | null;
      error: string | null;
    }[]
  >("phishing.names", { invalidate: false });
  const running = r.status === "running";
  const mail = fillMail(r, { name: t("phishing.exampleName"), company: r.company });
  return (
    <div>
      <PageHeader
        title={r.title}
        crumbs={<Link href="/phishing">{t("nav.phishing")}</Link>}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[r.status]}>{t(`phishing.status_${r.status}`)}</Badge>
            {t("phishing.started", { date: formatDate(r.startedAt) })}
            {r.finishedAt && ` · ${t("phishing.ended", { date: formatDate(r.finishedAt) })}`}
          </span>
        }
        actions={
          <>
            {demo && running && (
              <Link href="/phishing/inbox">
                <Button variant="primary">{t("phishing.inbox")}</Button>
              </Link>
            )}
            {can("admin.phishing") && (
              <Menu title={t("common.more")}>
                {running ? (
                  <MenuItem
                    onClick={() => confirm(t("phishing.finishConfirm")) && finish.mutate({ id: r.id })}
                  >
                    {t("phishing.finish")}
                  </MenuItem>
                ) : (
                  <MenuItem
                    className="text-red-600"
                    onClick={() => confirm(t("phishing.deleteConfirm")) && remove.mutate({ id: r.id })}
                  >
                    {t("common.delete")}
                  </MenuItem>
                )}
              </Menu>
            )}
          </>
        }
      />
      <ErrorBox error={finish.error ?? remove.error} />
      {r.error && (
        <p
          role="alert"
          className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {t("phishing.sendTrouble", { error: r.error })}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label={t("phishing.sent")}
          value={n.sent}
          why={
            r.lastSendAt
              ? t("phishing.moreComing", { n: n.people - n.sent, date: formatDate(r.lastSendAt) })
              : n.failed
                ? t("phishing.failed", { count: n.failed })
                : undefined
          }
        />
        <Stat
          label={t("phishing.clicked")}
          value={`${pct(n.clicked, n.sent)}%`}
          why={t("phishing.clickedWhy", { n: n.clicked, of: n.sent })}
        />
        <Stat
          label={t("phishing.reported")}
          value={`${pct(n.reported, n.sent)}%`}
          why={t("phishing.reportedWhy", { n: n.reported, of: n.sent })}
        />
      </div>
      {can("phishing.names") && (
        <Card title={t("phishing.whoTitle")} className="mt-4" padded={!names.data?.length}>
          <ErrorBox error={names.error} />
          {!names.data ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-ink-muted">{t("phishing.namesHelp")}</p>
              <Button disabled={names.isPending} onClick={() => names.mutate({ id: r.id })}>
                {t("phishing.showNames")}
              </Button>
            </div>
          ) : names.data.length ? (
            <Table
              head={[t("phishing.person"), t("phishing.sent"), t("phishing.clicked"), t("phishing.reported")]}
            >
              {names.data.map((p, i) => (
                <tr key={i}>
                  <td className="px-3 py-2">{p.name}</td>
                  <td className="px-3 py-2" title={p.error ?? undefined}>
                    {p.sentAt ? formatDate(p.sentAt) : p.error ? t("phishing.notSent") : "—"}
                  </td>
                  <td className="px-3 py-2">{p.clickedAt ? formatDate(p.clickedAt) : "—"}</td>
                  <td className="px-3 py-2">{p.reportedAt ? formatDate(p.reportedAt) : "—"}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-ink-muted">{t("phishing.namesGone")}</p>
          )}
        </Card>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-sm font-semibold">{t("phishing.theMail")}</h2>
          <MailView from={`${mail.fromName} <${r.sender}>`} mail={mail} signs={mail.signs} />
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">{t("phishing.signs")}</h2>
          <SignList signs={mail.signs} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- for everyone
/** The mail someone got, with what gave it away, in the mail's language. */
function Reveal({ mail, title, text }: { mail: Revealed; title: string; text: string }) {
  const { i18n } = useTranslation();
  const t = i18n.getFixedT(mail.language);
  return (
    <div lang={mail.language}>
      <h1 className="text-xl font-semibold">{t(title)}</h1>
      <p className="mt-1 text-sm text-ink-muted">{t(text)}</p>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <MailView from={mail.from} mail={mail} signs={mail.signs} />
        <div>
          <h2 className="mb-3 text-sm font-semibold">{t("phishing.whatGaveItAway")}</h2>
          <SignList signs={mail.signs} />
          <p className="mt-4 rounded border border-line bg-subtle p-3 text-sm">{t("phishing.nextTime")}</p>
        </div>
      </div>
    </div>
  );
}

/** Where the link in a training mail goes: works without signing in. */
function LandingPage({ token }: { token: string }) {
  const { t } = useTranslation();
  const open = useMutateOp<Revealed & { test: boolean }>("phishing.open", { invalidate: false });
  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      {open.data ? (
        <Reveal mail={open.data} title="phishing.caught" text="phishing.caughtText" />
      ) : (
        <div className="mx-auto mt-16 max-w-sm space-y-4 text-center">
          <ErrorBox error={open.error && t("phishing.linkGone")} />
          {/* Programs that check links open the page as well: only a person presses the button. */}
          {!open.error && (
            <>
              <p className="text-sm text-ink-muted">{t("phishing.landing")}</p>
              <Button variant="primary" disabled={open.isPending} onClick={() => open.mutate({ token })}>
                {t("phishing.continue")}
              </Button>
            </>
          )}
        </div>
      )}
    </main>
  );
}

type Report = { training: false } | ({ training: true } & Revealed);

function ReportPage() {
  const { t } = useTranslation();
  const empty = { from: "", subject: "", text: "" };
  const [v, setV] = useState(empty);
  const report = useMutateOp<Report>("phishing.report");
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: e.target.value });
  const again = (
    <Button
      className="mt-5"
      onClick={() => {
        setV(empty);
        report.reset();
      }}
    >
      {t("phishing.reportAnother")}
    </Button>
  );
  if (report.data?.training)
    return (
      <>
        <Reveal mail={report.data} title="phishing.spotted" text="phishing.spottedText" />
        {again}
      </>
    );
  if (report.data)
    return (
      <div className="max-w-2xl" role="status">
        <PageHeader title={t("phishing.thanks")} />
        <p className="text-sm">{t("phishing.thanksText")}</p>
        {again}
      </div>
    );
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("nav.reportMail")} subtitle={t("phishing.reportSubtitle")} />
      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            report.mutate(v);
          }}
        >
          <ErrorBox error={report.error} />
          <Field label={t("phishing.reportSubject")} htmlFor="r-subject">
            <Input id="r-subject" required maxLength={300} value={v.subject} onChange={set("subject")} />
          </Field>
          <Field label={t("phishing.reportFrom")} htmlFor="r-from">
            <Input id="r-from" maxLength={200} value={v.from} onChange={set("from")} />
          </Field>
          <Field label={t("phishing.reportText")} help={t("phishing.reportTextHelp")} htmlFor="r-text">
            <Textarea id="r-text" rows={6} maxLength={20000} value={v.text} onChange={set("text")} />
          </Field>
          <Button type="submit" variant="primary" disabled={report.isPending || !v.subject.trim()}>
            {t("phishing.reportSend")}
          </Button>
        </form>
      </Card>
    </div>
  );
}

interface InboxMail extends MailText {
  from: string;
  token: string;
  sentAt: string;
}
/** Only in the demo, which cannot send: the mails the visitor would have got. */
function InboxPage() {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const inbox = useMutateOp<InboxMail[]>("phishing.inbox", { invalidate: false });
  const { mutate } = inbox;
  useEffect(() => mutate({}), [mutate]);
  if (inbox.error) return <ErrorBox error={inbox.error} />;
  if (!inbox.data) return <Spinner />;
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t("phishing.inbox")}
        subtitle={t("phishing.inboxHelp")}
        crumbs={<Link href="/phishing">{t("nav.phishing")}</Link>}
        actions={
          <Link href="/report-mail">
            <Button>{t("nav.reportMail")}</Button>
          </Link>
        }
      />
      {!inbox.data.length && <EmptyState title={t("phishing.inboxEmpty")} />}
      <div className="space-y-4">
        {inbox.data.map((m) => (
          <MailView key={m.token} from={m.from} mail={m} onLink={() => navigate(`/m/${m.token}`)} />
        ))}
      </div>
    </div>
  );
}

export const phishingUi: ModuleUi = {
  moduleId: "phishing",
  nav: [
    { to: "/phishing", label: "nav.phishing", icon: "✉", area: "controls" },
    { to: "/report-mail", label: "nav.reportMail", icon: "⚑", area: "incidents" },
  ],
  pages: [
    { path: "/phishing", component: () => <RoundsPage /> },
    { path: "/phishing/new", component: () => <Editor /> },
    { path: "/phishing/inbox", component: () => <InboxPage /> },
    { path: "/phishing/:id", component: ({ params }) => <RoundPage id={params.id!} /> },
    { path: "/report-mail", component: () => <ReportPage /> },
  ],
  publicPages: [{ path: "/m/:token", component: ({ params }) => <LandingPage token={params.token!} /> }],
};
export default phishingUi;
