import fs from 'node:fs/promises';
import path from 'node:path';
import { FeatureRealityEngine } from '../../src/graph/engine.js';
import { RealityAuditEngine } from '../../src/scanner/engine.js';

export interface HoldoutGroundTruthItem {
  ruleId: string;
  filePath: string;
  line: number;
  verdict: 'TP' | 'FP';
  rationale: string;
}

export interface HoldoutRepoSpec {
  id: string;
  githubRepo: string;
  url: string;
  category: string;
  license: 'MIT';
  pinnedCommit: string;
  inspectedFindings: HoldoutGroundTruthItem[];
}

export const BLIND_HOLDOUT_REPOSITORIES: HoldoutRepoSpec[] = [
  {
    id: 'marketing-dashboard',
    githubRepo: 'builderz-labs/marketing-dashboard',
    url: 'https://github.com/builderz-labs/marketing-dashboard',
    category: 'CRM / Marketing Ops Dashboard',
    license: 'MIT',
    pinnedCommit: '2017436',
    inspectedFindings: [
      {
        ruleId: 'NP-STATE-004',
        filePath: 'src/components/layout/header-bar.tsx',
        line: 259,
        verdict: 'FP',
        rationale: 'Clock display updater inside useEffect + setInterval(update, 30_000).',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'src/components/ui/toast.tsx',
        line: 27,
        verdict: 'FP',
        rationale: 'In-memory Zustand UI toast queue store with auto-dismiss timeout.',
      },
    ],
  },
  {
    id: 'auto-crm',
    githubRepo: 'soyenriquerocha/auto-crm',
    url: 'https://github.com/soyenriquerocha/auto-crm',
    category: 'AI CRM Application',
    license: 'MIT',
    pinnedCommit: 'd8c4666',
    inspectedFindings: [
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/layout/Header.tsx',
        line: 41,
        verdict: 'TP',
        rationale: 'Notification Bell <Button variant="ghost" size="icon"> has no onClick, menu trigger, or Link.',
      },
    ],
  },
  {
    id: 'enterprise-commerce',
    githubRepo: 'Blazity/enterprise-commerce',
    url: 'https://github.com/Blazity/enterprise-commerce',
    category: 'E-commerce Monorepo Storefront',
    license: 'MIT',
    pinnedCommit: 'fda12d6',
    inspectedFindings: [
      {
        ruleId: 'NP-SIM-002',
        filePath: 'starters/shopify-algolia/components/modals/review-modal.tsx',
        line: 54,
        verdict: 'FP',
        rationale: 'Calls await submitReview(...) imported via tsconfig baseUrl non-relative specifier.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'starters/shopify-algolia/components/footer.tsx',
        line: 15,
        verdict: 'TP',
        rationale: 'Newsletter <Button type="submit">Subscribe</Button> sits inside a <div> with no <form>.',
      },
      {
        ruleId: 'NP-STATE-001',
        filePath: 'starters/shopify-algolia/components/modals/review-modal.tsx',
        line: 55,
        verdict: 'FP',
        rationale: 'Same unresolved baseUrl server action submitReview() precedes setPid(null).',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'starters/shopify-algolia/components/modals/review-modal.tsx',
        line: 165,
        verdict: 'FP',
        rationale: 'Uses HTML5 external <Button form="reviewForm" type="submit"> binding.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'starters/shopify-algolia/components/navigation-bar/navigation-bar.tsx',
        line: 78,
        verdict: 'FP',
        rationale: 'Bound imperatively via document.querySelector(".burger") in mobile-inline-script.ts.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'starters/shopify-algolia/components/navigation-bar/navigation-bar.tsx',
        line: 111,
        verdict: 'FP',
        rationale: 'Bound imperatively via document.querySelector(".menu-close-button") in mobile-inline-script.ts.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'starters/shopify-algolia/hooks/use-responsive-carousel.ts',
        line: 49,
        verdict: 'FP',
        rationale: 'Window resize viewport listener mutating responsive carousel layout state.',
      },
    ],
  },
];

async function runBlindHoldout(): Promise<void> {
  const repoRoot = path.resolve(import.meta.dirname, '..', '..');
  const holdoutRoot = path.join(repoRoot, '.external-repos-holdout');
  const resultsDir = path.join(repoRoot, 'evaluation', 'external', 'results');
  const auditEngine = new RealityAuditEngine();
  const featureEngine = new FeatureRealityEngine(auditEngine);

  let totalFiles = 0;
  let totalTp = 0;
  let totalFp = 0;
  let totalDuration = 0;
  const rows: Array<{
    repo: string;
    commit: string;
    category: string;
    files: number;
    detected: number;
    tp: number;
    fp: number;
    precision: number | null;
    fprPerFile: number;
    features: number;
    durationMs: number;
  }> = [];

  for (const spec of BLIND_HOLDOUT_REPOSITORIES) {
    const targetPath = path.join(holdoutRoot, spec.id);
    const start = performance.now();
    const audit = await auditEngine.scan({ targetPath });
    const map = await featureEngine.analyze({ targetPath });
    const durationMs = Math.round(performance.now() - start);

    const gtMap = new Map(
      spec.inspectedFindings.map((g) => [`${g.ruleId}|${g.filePath.replace(/\\/g, '/')}|${g.line}`, g]),
    );
    let tp = 0;
    let fp = 0;
    for (const f of audit.findings) {
      const gt = gtMap.get(`${f.ruleId}|${f.filePath.replace(/\\/g, '/')}|${f.line}`);
      if (!gt) {
        throw new Error(`Unexpected unlabeled holdout finding: ${spec.id} ${f.ruleId} ${f.filePath}:${f.line}`);
      }
      if (gt.verdict === 'TP') tp += 1;
      else fp += 1;
    }

    totalFiles += audit.summary.filesScanned;
    totalTp += tp;
    totalFp += fp;
    totalDuration += durationMs;

    rows.push({
      repo: spec.githubRepo,
      commit: spec.pinnedCommit,
      category: spec.category,
      files: audit.summary.filesScanned,
      detected: audit.findings.length,
      tp,
      fp,
      precision: audit.findings.length > 0 ? Number((tp / audit.findings.length).toFixed(4)) : null,
      fprPerFile: Number((fp / Math.max(1, audit.summary.filesScanned)).toFixed(4)),
      features: map.features.length,
      durationMs,
    });
  }

  const totalDetected = totalTp + totalFp;
  const precision = totalDetected > 0 ? Number((totalTp / totalDetected).toFixed(4)) : null;
  const fprPerFile = totalFiles > 0 ? Number((totalFp / totalFiles).toFixed(4)) : 0;

  const jsonOut = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    scope: 'blind-holdout-untuned',
    repositoriesEvaluated: rows.length,
    totalFilesScanned: totalFiles,
    totalDetected,
    truePositives: totalTp,
    falsePositives: totalFp,
    precision,
    falsePositiveRatePerFinding: totalDetected > 0 ? Number((totalFp / totalDetected).toFixed(4)) : null,
    falsePositiveRatePerFile: fprPerFile,
    totalDurationMs: totalDuration,
    repositories: rows,
  };

  await fs.mkdir(resultsDir, { recursive: true });
  await fs.writeFile(
    path.join(resultsDir, 'latest-holdout-eval.json'),
    JSON.stringify(jsonOut, null, 2),
    'utf8',
  );

  const md = [
    '# Blind Holdout Repository Evaluation Report (Phase 5.1)',
    '',
    `> **Generated:** ${jsonOut.generatedAt}  `,
    '> **Protocol:** Detectors were frozen BEFORE inspecting any code or findings in these 3 MIT-licensed holdout repositories.',
    '',
    `- **Repositories:** ${rows.length} | **Files Scanned:** ${totalFiles}`,
    `- **Findings:** ${totalDetected} (\`TP=${totalTp}\`, \`FP=${totalFp}\`)`,
    `- **Holdout Precision:** ${precision !== null ? `${(precision * 100).toFixed(1)}%` : 'N/A'}`,
    `- **Holdout FPR per File:** ${(fprPerFile * 100).toFixed(2)}%`,
    '',
    '| Repository (MIT) | Commit | Category | Files | Findings (TP/FP) | Precision | FPR/File | Features |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.repo} | \`${r.commit}\` | ${r.category} | ${r.files} | ${r.detected} (${r.tp}/${r.fp}) | ${r.precision !== null ? `${(r.precision * 100).toFixed(1)}%` : 'N/A'} | ${(r.fprPerFile * 100).toFixed(2)}% | ${r.features} |`,
    ),
    '',
    '## Unresolved Generalization Gaps Surfaced by Blind Holdout',
    '',
    '1. Non-relative `tsconfig` `baseUrl` monorepo imports (`import { submitReview } from "app/actions/..."`) without `@/` or relative prefixes are treated as external packages.',
    '2. HTML5 external `<Button form="formId" type="submit">` buttons mounted outside JSX `<form>` elements.',
    '3. Imperative DOM selectors (`document.querySelector(".burger").addEventListener("click", ...)`) in separate script files.',
    '4. Responsive layout resize hooks (`setViewport`) and UI toast queue stores (`useToast`) without persistence semantics.',
    '',
  ].join('\n');

  await fs.writeFile(path.join(resultsDir, 'latest-holdout-eval.md'), md, 'utf8');

  console.log('\nBlind Holdout Evaluation (Untuned):');
  console.log(`Files=${totalFiles} Detected=${totalDetected} TP=${totalTp} FP=${totalFp} Precision=${precision !== null ? `${(precision * 100).toFixed(1)}%` : 'N/A'} FPR/file=${(fprPerFile * 100).toFixed(2)}%`);
  for (const r of rows) {
    console.log(`  - ${r.repo} (${r.commit}): files=${r.files} TP=${r.tp} FP=${r.fp} features=${r.features} ${r.durationMs}ms`);
  }
}

void runBlindHoldout();
