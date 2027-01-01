import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  Brain,
  Clock,
  Cloud,
  Container,
  CreditCard,
  Database,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Lightbulb,
  Mail,
  Package,
  Search,
  Server,
  Shuffle,
  Tag,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { DeployTarget, InfraComponent, InfraEvidence, Pipeline, PipelineJob, ProjectCloud, StepKind } from "../../bridge/types";
import { LoadingBar } from "../../components/Preloader";
import { useAppStore } from "../../stores/appStore";
import { COMPONENT_KINDS } from "../system/infraTopology";
import { cloudNotes, deploys, groupByPlace, jobColumns, jobKey, jobKinds, jobTargets, related, runsCode } from "./cloudModel";
import "./cloud.css";

type Icon = typeof Cloud;

const TARGET_ICON: Record<DeployTarget["kind"], Icon> = {
  hosting: Zap,
  containers: Container,
  server: Server,
  iac: Layers,
  registry: Package,
  release: Tag,
  store: Package,
};
const TARGET_KIND: Record<DeployTarget["kind"], string> = {
  hosting: "Hosting",
  containers: "Containers",
  server: "Server",
  iac: "Infrastructure as code",
  registry: "Registry",
  release: "Releases",
  store: "App delivery",
};
const COMPONENT_ICON: Record<string, Icon> = {
  database: Database,
  cache: Zap,
  storage: HardDrive,
  search: Search,
  queue: Shuffle,
  topic: Shuffle,
  stream: Shuffle,
  cron: Clock,
  compute: Server,
  gateway: Globe,
  cdn: Globe,
  email: Mail,
  auth: KeyRound,
  secrets: KeyRound,
  ai: Brain,
  payment: CreditCard,
  monitoring: Bell,
};
const STEP_LABEL: Record<StepKind, string> = { check: "Checks", test: "Tests", build: "Build", migrate: "Migrate", deploy: "Deploy" };

/** Sending an image or a package somewhere does not run it. */
const stepLabel = (cloud: ProjectCloud, kind: StepKind, targets: string[]) =>
  kind === "deploy" && cloud.targets.filter((t) => targets.includes(t.id)).every((t) => ["registry", "release", "store"].includes(t.kind))
    ? "Publish"
    : STEP_LABEL[kind];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const place = (e: InfraEvidence) => `${e.file}:${e.line}`;

const Env: React.FC<{ name: string }> = ({ name }) => (
  <span className={`cloud-env is-${name === "production" ? "production" : name === "staging" ? "staging" : "other"}`}>{name}</span>
);

const Places: React.FC<{ evidence: InfraEvidence[]; onCopy: (text: string) => void }> = ({ evidence, onCopy }) => (
  <section>
    <h4>Found in</h4>
    {evidence.map((e) => (
      <button key={`${place(e)}/${e.note}`} className="infra-row is-place" title={`Copy ${e.repoPath}/${place(e)}`} onClick={() => onCopy(`${e.repoPath}/${place(e)}`)}>
        <code>{place(e)}</code>
        <small>{e.note}</small>
      </button>
    ))}
  </section>
);

interface Shared {
  cloud: ProjectCloud;
  lit: Set<string>;
  selected: string | null;
  env: string | null;
  onSelect: (id: string) => void;
}

/** Nothing is dimmed until something is chosen. */
const state = (s: Shared, id: string, environments: string[]) => {
  const outside = s.env !== null && environments.length > 0 && !environments.includes(s.env);
  const dim = outside || (s.selected !== null && !s.lit.has(id));
  return `${s.selected === id ? " is-selected" : ""}${dim ? " is-dim" : ""}`;
};

const JobCard: React.FC<Shared & { pipeline: Pipeline; job: PipelineJob }> = ({ pipeline, job, ...s }) => {
  const key = jobKey(pipeline, job);
  const targets = jobTargets(job);
  const name = new Map(s.cloud.targets.map((t) => [t.id, t.name]));
  return (
    <button className={`cloud-job${targets.length ? " is-deploy" : ""}${state(s, key, job.environment ? [job.environment] : [])}`} aria-pressed={s.selected === key} onClick={() => s.onSelect(key)}>
      <strong>{job.name}</strong>
      <span className="cloud-kinds">
        {jobKinds(job).map((k) => (
          <span key={k} className={`cloud-kind is-${k}`}>
            {stepLabel(s.cloud, k, targets)}
          </span>
        ))}
        {job.environment && <Env name={job.environment} />}
      </span>
      {targets.length > 0 && (
        <span className="cloud-job-targets">
          <ArrowRight size={11} /> {targets.map((t) => name.get(t) ?? t).join(", ")}
        </span>
      )}
      {job.only && <small>only on {job.only}</small>}
    </button>
  );
};

const PipelineRow: React.FC<Shared & { pipeline: Pipeline }> = ({ pipeline, ...s }) => (
  <div className="cloud-pipeline">
    <header>
      <strong>{pipeline.name}</strong>
      <small>
        {pipeline.system} · {pipeline.evidence.file}
      </small>
    </header>
    <div className="cloud-track">
      <div className="cloud-starts">
        {(pipeline.triggers.length ? pipeline.triggers : ["start not known"]).map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      {jobColumns(pipeline.jobs).map((column, i) => (
        <React.Fragment key={i}>
          <ArrowRight className="cloud-arrow" size={16} aria-label="then" />
          <div className="cloud-column">
            {column.map((j) => (
              <JobCard key={j.id} {...s} pipeline={pipeline} job={j} />
            ))}
          </div>
        </React.Fragment>
      ))}
    </div>
  </div>
);

const TargetCard: React.FC<Shared & { target: DeployTarget }> = ({ target: t, ...s }) => {
  const Icon = TARGET_ICON[t.kind];
  const items = t.items.map((i) => i.name);
  return (
    <button className={`cloud-card is-target${state(s, t.id, t.environments)}`} aria-pressed={s.selected === t.id} onClick={() => s.onSelect(t.id)}>
      <Icon size={16} />
      <span>
        <strong>{t.name}</strong>
        {items.length > 0 && <small>{items.slice(0, 4).join(", ") + (items.length > 4 ? ` and ${items.length - 4} more` : "")}</small>}
        <small>{t.facts.filter((f) => /^(Domain|Region)/.test(f)).slice(0, 2).join(" · ") || TARGET_KIND[t.kind]}</small>
        {t.environments.length > 0 && (
          <span className="cloud-kinds">
            {t.environments.map((e) => (
              <Env key={e} name={e} />
            ))}
          </span>
        )}
      </span>
    </button>
  );
};

const ComponentCard: React.FC<Shared & { component: InfraComponent }> = ({ component: c, ...s }) => {
  const Icon = COMPONENT_ICON[c.kind] ?? Cloud;
  const tag = COMPONENT_KINDS[c.kind]?.tag ?? "SERVICE";
  return (
    <button className={`cloud-card${state(s, c.id, [])}`} aria-pressed={s.selected === c.id} onClick={() => s.onSelect(c.id)}>
      <Icon size={16} />
      <span>
        <strong>{c.name}</strong>
        <small>{c.tech !== c.name ? c.tech : tag.charAt(0) + tag.slice(1).toLowerCase().replace("api", "API")}</small>
      </span>
    </button>
  );
};

const Details: React.FC<Shared & { onClose: () => void; onCopy: (text: string) => void }> = ({ onClose, onCopy, ...s }) => {
  const { cloud, selected, onSelect } = s;
  const target = cloud.targets.find((t) => t.id === selected);
  const component = cloud.inventory.components.find((c) => c.id === selected);
  const job = cloud.pipelines.flatMap((p) => p.jobs.map((j) => ({ p, j }))).find(({ p, j }) => jobKey(p, j) === selected);
  const nameOf = new Map([...cloud.inventory.units, ...cloud.inventory.components].map((x) => [x.id, x.name]));
  const components = new Set(cloud.inventory.components.map((c) => c.id));
  const head = (title: string, sub: string) => (
    <header>
      <div>
        <h3>{title}</h3>
        <small>{sub}</small>
      </div>
      <button className="icon-btn" aria-label="Close details" onClick={onClose}>
        <X size={14} />
      </button>
    </header>
  );
  const facts = (list: string[]) =>
    list.length > 0 && (
      <div className="infra-facts">
        {list.map((f) => (
          <span key={f}>{f}</span>
        ))}
      </div>
    );

  if (target) {
    return (
      <aside className="cloud-details" aria-label="Details">
        {head(target.name, TARGET_KIND[target.kind])}
        {facts(target.facts)}
        {target.items.length > 0 && (
          <section>
            <h4>{target.kind === "iac" ? "Set up by" : "Deployed here"}</h4>
            {target.items.map((i) => (
              <button key={i.name} className="infra-row" title={`Copy ${i.evidence.repoPath}/${place(i.evidence)}`} onClick={() => onCopy(`${i.evidence.repoPath}/${place(i.evidence)}`)}>
                <strong>{i.name}</strong>
                <small>{i.evidence.file}</small>
              </button>
            ))}
          </section>
        )}
        <section>
          <h4>How it gets there</h4>
          {target.routes.length === 0 && <p>Nothing in this repository deploys to it. That happens by hand or through the platform&apos;s own Git connection.</p>}
          {target.routes.map((r, i) => {
            const p = cloud.pipelines.find((x) => x.id === r.pipeline);
            const j = p?.jobs.find((x) => x.id === r.job);
            return (
              <button key={i} className="cloud-route" onClick={() => (p && j ? onSelect(jobKey(p, j)) : onCopy(`${r.evidence.repoPath}/${place(r.evidence)}`))}>
                <strong>{p ? `${p.name} › ${j?.name ?? ""}` : r.label}</strong> {r.environment && <Env name={r.environment} />}
                <small>
                  {r.kind === "command" ? `run by someone · ${r.evidence.note}` : `${r.triggers.join(", ") || "start not known"}${p ? ` · ${r.label}` : ""}`}
                </small>
              </button>
            );
          })}
        </section>
        <Places evidence={target.evidence} onCopy={onCopy} />
      </aside>
    );
  }
  if (component) {
    const links = cloud.inventory.links.filter((l) => l.from === component.id || l.to === component.id);
    return (
      <aside className="cloud-details" aria-label="Details">
        {head(component.name, component.tech)}
        {facts([...(component.declared ? [] : ["Found in code only"]), ...component.facts])}
        {component.items.length > 0 && (
          <section>
            <h4>Tables ({component.items.length})</h4>
            <p>{component.items.join(", ")}</p>
          </section>
        )}
        {links.length > 0 && (
          <section>
            <h4>Connections</h4>
            {links.map((l) => {
              const out = l.from === component.id;
              const other = out ? l.to : l.from;
              return (
                <button key={l.id} className="infra-row" disabled={!components.has(other)} onClick={() => onSelect(other)}>
                  <span aria-label={out ? "to" : "from"}>{out ? "→" : "←"}</span>
                  <strong>{nameOf.get(other) ?? other}</strong>
                  <small>{l.label}</small>
                </button>
              );
            })}
          </section>
        )}
        <Places evidence={component.evidence} onCopy={onCopy} />
      </aside>
    );
  }
  if (!job) return null;
  const { p, j } = job;
  return (
    <aside className="cloud-details" aria-label="Details">
      {head(j.name, `${p.name} · ${p.system}`)}
      <div className="infra-facts">
        {(j.only ? [j.only] : p.triggers).map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <section>
        <h4>Steps</h4>
        <ol className="cloud-steps">
          {j.steps.map((step, i) => (
            <li key={i}>
              {step.label || "Command"}
              {step.kinds.map((k) => (
                <span key={k} className={`cloud-kind is-${k}`}>
                  {stepLabel(cloud, k, step.targets)}
                </span>
              ))}
            </li>
          ))}
        </ol>
      </section>
      {jobTargets(j).length > 0 && (
        <section>
          <h4>Deploys to</h4>
          {cloud.targets
            .filter((t) => jobTargets(j).includes(t.id))
            .map((t) => (
              <button key={t.id} className="infra-row" onClick={() => onSelect(t.id)}>
                <span>→</span>
                <strong>{t.name}</strong>
              </button>
            ))}
        </section>
      )}
      {p.secrets.length > 0 && (
        <section>
          <h4>Secrets the pipeline needs</h4>
          <p>{p.secrets.join(", ")}</p>
        </section>
      )}
      <Places evidence={[{ ...p.evidence, line: j.line, note: "job" }]} onCopy={onCopy} />
    </aside>
  );
};

export const CloudPage: React.FC<{ cloud: ProjectCloud; onCopy: (text: string) => void }> = ({ cloud, onCopy }) => {
  const [chosen, setSelected] = useState<string | null>(null);
  const [chosenEnv, setEnv] = useState<string | null>(null);
  const groups = useMemo(() => groupByPlace(cloud), [cloud]);
  const notes = useMemo(() => cloudNotes(cloud), [cloud]);
  const ids = useMemo(
    () =>
      new Set([
        ...cloud.targets.map((t) => t.id),
        ...cloud.inventory.components.map((c) => c.id),
        ...cloud.pipelines.flatMap((p) => p.jobs.map((j) => jobKey(p, j))),
      ]),
    [cloud]
  );
  // A refresh can remove what was chosen.
  const selected = chosen && ids.has(chosen) ? chosen : null;
  const env = chosenEnv && cloud.environments.includes(chosenEnv) ? chosenEnv : null;
  const lit = useMemo(() => related(cloud, selected), [cloud, selected]);
  const shared: Shared = { cloud, lit, selected, env, onSelect: (id) => setSelected((old) => (old === id ? null : id)) };

  const own = cloud.pipelines.filter((p) => p.related);
  const others = cloud.pipelines.filter((p) => !p.related);
  const ordered = [...own].sort((a, b) => Number(deploys(b)) - Number(deploys(a)));
  const delivery = cloud.targets.filter((t) => !runsCode(t));
  const commands = cloud.targets.flatMap((t) => t.routes.filter((r) => r.kind === "command").map((r) => ({ t, r })));
  const clouds = groups.filter((g) => g.targets.length > 0 || !["saas", "embedded", "local", "unplaced"].includes(g.id));
  const isEmpty = cloud.targets.length === 0 && cloud.pipelines.length === 0 && groups.length === 0 && cloud.images.length === 0;

  if (isEmpty) {
    return (
      <div className="cloud-view cloud-empty">
        <Cloud size={30} />
        <h2>No cloud or deployment found in this project</h2>
        <p>
          Nothing here describes a pipeline, a hosting platform, infrastructure code, containers or a cloud service. When a file such as a
          GitHub workflow, wrangler.toml, vercel.json, Terraform, Kubernetes or Compose is added, it appears here.
        </p>
      </div>
    );
  }
  return (
    <div className="cloud-view">
      <div className="cloud-page">
        <header className="cloud-head">
          <h2>Cloud &amp; deployment</h2>
          <p>
            {clouds.length ? `Runs on ${clouds.map((g) => (g.id === "self-hosted" ? "own servers" : g.label)).join(", ")}. ` : "No hosting was found for this project. "}
            Read from the files of the project. Live accounts are not checked.
          </p>
          {cloud.environments.length > 0 && (
            <div className="cloud-envs" role="group" aria-label="Environments">
              <button className={env ? "" : "active"} onClick={() => setEnv(null)}>
                All environments
              </button>
              {cloud.environments.map((e) => (
                <button key={e} className={env === e ? "active" : ""} aria-pressed={env === e} onClick={() => setEnv(env === e ? null : e)}>
                  {e}
                </button>
              ))}
            </div>
          )}
        </header>

        {notes.length > 0 && (
          <ul className="cloud-notes" aria-label="Worth a look">
            {notes.map((n) => (
              <li key={n}>
                <Lightbulb size={14} /> {n}
              </li>
            ))}
          </ul>
        )}

        {(own.length > 0 || commands.length > 0 || delivery.length > 0 || cloud.images.length > 0) && (
          <section>
            <h3>How it is deployed</h3>
            {ordered.map((p) => (
              <PipelineRow key={p.id} {...shared} pipeline={p} />
            ))}
            {commands.length > 0 && (
              <div className="cloud-pipeline">
                <header>
                  <strong>By hand</strong>
                  <small>commands someone runs on their own computer</small>
                </header>
                {commands.map(({ t, r }, i) => (
                  <button key={i} className={`cloud-command${state(shared, t.id, r.environment ? [r.environment] : [])}`} onClick={() => shared.onSelect(t.id)}>
                    <Terminal size={13} /> <code>{r.label}</code> <ArrowRight size={12} /> {t.name} {r.environment && <Env name={r.environment} />}
                    <small>{r.evidence.file}</small>
                  </button>
                ))}
              </div>
            )}
            {delivery.length > 0 && (
              <div className="cloud-cards">
                {delivery.map((t) => (
                  <TargetCard key={t.id} {...shared} target={t} />
                ))}
              </div>
            )}
            {cloud.images.length > 0 && (
              <p className="cloud-images">
                <Container size={13} /> {plural(cloud.images.length, "container image")}:{" "}
                {cloud.images.map((i) => (
                  <button key={i.evidence.file} title={`Copy ${place(i.evidence)}`} onClick={() => onCopy(`${i.evidence.repoPath}/${place(i.evidence)}`)}>
                    {i.evidence.file} <small>{i.evidence.note}</small>
                  </button>
                ))}
              </p>
            )}
            {others.length > 0 && (
              <details className="cloud-others">
                <summary>{plural(others.length, "pipeline")} for other parts of this repository</summary>
                {others.map((p) => (
                  <PipelineRow key={p.id} {...shared} pipeline={p} />
                ))}
              </details>
            )}
          </section>
        )}

        {groups.length > 0 && (
          <section>
            <h3>Where it runs</h3>
            <div className="cloud-groups">
              {groups.map((g) => (
                <div key={g.id} className={`cloud-group is-${g.id}`}>
                  <header title={g.hint}>
                    <strong>{g.label}</strong>
                    {g.hint && <small>{g.hint}</small>}
                  </header>
                  <div className="cloud-cards">
                    {g.targets.map((t) => (
                      <TargetCard key={t.id} {...shared} target={t} />
                    ))}
                    {g.components.map((c) => (
                      <ComponentCard key={c.id} {...shared} component={c} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {cloud.truncated && <p className="cloud-hint">This repository is large, so only a part of it was read.</p>}
      </div>
      {selected && <Details {...shared} onClose={() => setSelected(null)} onCopy={onCopy} />}
    </div>
  );
};

/** The cloud services of the open project and how it is deployed. */
export const CloudView: React.FC<{ repoPath: string }> = ({ repoPath }) => {
  const showToast = useAppStore((s) => s.showToast);
  // Every refresh of the project, also after a file changed, makes a new list.
  const revision = useAppStore((s) => s.docs);
  const [cloud, setCloud] = useState<ProjectCloud | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    dcosmosBridge
      .scanProjectCloud(repoPath)
      .then((c) => {
        if (gone) return;
        setError(null);
        setCloud((old) => (JSON.stringify(old) === JSON.stringify(c) ? old : c));
      })
      .catch((e) => !gone && setError(String(e)));
    return () => {
      gone = true;
    };
  }, [repoPath, revision]);

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(
      () => showToast(`Copied ${text}`),
      () => showToast("Could not copy")
    );
  };
  if (error && !cloud) {
    return (
      <div className="cloud-view">
        <div className="inline-error">{error}</div>
      </div>
    );
  }
  if (!cloud) {
    return (
      <div className="cloud-view">
        <LoadingBar label="Reading pipelines and cloud services" />
      </div>
    );
  }
  return <CloudPage cloud={cloud} onCopy={copy} />;
};
