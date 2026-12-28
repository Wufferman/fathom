import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  LinkPicker,
  PageHeader,
  Progress,
  Spinner,
  useCan,
  type ResolvedLink,
  useOp,
} from "@fathom/ui";
import { Link } from "wouter";

interface Item {
  id: string;
  key: string;
  clause: string;
  title: string;
  suggested_doc_type: string | null;
  links: ResolvedLink[];
  satisfied: boolean;
}

export function Checklist() {
  const { t } = useTranslation();
  const can = useCan();
  const items = useOp<Item[]>("checklist.get");
  const [picking, setPicking] = useState<string | null>(null);
  if (!items.data) return <Spinner />;
  const done = items.data.filter((i) => i.satisfied).length;
  return (
    <div>
      <PageHeader title={t("nav.checklist")} subtitle={t("checklist.subtitle")} />
      <Card className="mb-4">
        <div className="flex items-center gap-3 text-sm">
          <span>{t("checklist.progress", { done, total: items.data.length })}</span>
          <Progress className="flex-1" value={done} total={items.data.length} />
        </div>
      </Card>
      <Card padded={false}>
        <ul className="divide-y divide-line" data-testid="checklist">
          {items.data.map((i) => (
            <li key={i.id} className="flex items-start gap-3 px-4 py-3">
              <span aria-hidden className={i.satisfied ? "text-emerald-600" : "text-ink-faint"}>
                {i.satisfied ? "✓" : "○"}
              </span>
              <div className="flex-1">
                <div className="text-sm font-medium">
                  <span className="mr-2 font-mono text-xs text-ink-muted">{i.clause}</span>
                  {i.title}
                </div>
                {i.suggested_doc_type && (
                  <div className="text-xs text-ink-faint">
                    {t("checklist.suggested")}: {i.suggested_doc_type}
                  </div>
                )}
                {i.links.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {i.links.map((l) => (
                      <Link key={l.linkId} href={l.href}>
                        <Badge tone="blue">
                          {l.typeLabel}: {l.title}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              {can("requirements.write") && (
                <Button size="sm" onClick={() => setPicking(i.key)}>
                  {t("links.add")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {picking && (
        <LinkPicker
          open
          onClose={() => setPicking(null)}
          fromType="checklist"
          fromId={picking}
          allow={["document", "policy", "evidence"]}
          relation="evidence"
        />
      )}
    </div>
  );
}
