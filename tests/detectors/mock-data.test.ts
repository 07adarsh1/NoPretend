import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import { MockDataDetector } from '../../src/detectors/mock-data.detector.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry, FileRole } from '../../src/types/index.js';

function runMockDetector(
  filesSpec: Array<{ path: string; content: string; role?: FileRole; jsonData?: unknown }>
) {
  const entries: FileEntry[] = filesSpec.map((f) => {
    const ext = f.path.endsWith('.json') ? '.json' : '.tsx';
    return {
      absolutePath: `/project/${f.path}`,
      relativePath: f.path,
      extension: ext,
      role: f.role ?? 'app',
      content: f.content,
      jsonData: f.jsonData,
      sourceFile:
        ext === '.json'
          ? undefined
          : ts.createSourceFile(f.path, f.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    };
  });

  const project = buildProjectIndex('/project', entries);
  const detector = new MockDataDetector();

  return entries.flatMap((file) =>
    detector.detect({ file, project, config: DEFAULT_SCAN_CONFIG })
  );
}

describe('MockDataDetector', () => {
  it('flags imported mock datasets in application components', () => {
    const findings = runMockDetector([
      {
        path: 'src/mocks/users.ts',
        role: 'fixture-module',
        content: `export const mockUsers = [{ id: '1', name: 'Alice' }];`
      },
      {
        path: 'src/components/UsersTable.tsx',
        content: `import { mockUsers } from '../mocks/users';\nexport function UsersTable() { return <div>{mockUsers.length}</div>; }`
      }
    ]);

    expect(findings.some((f) => f.ruleId === 'NP-MOCK-001' && f.classification === 'MOCKED')).toBe(
      true
    );
  });

  it('flags faker usage in application code', () => {
    const findings = runMockDetector([
      {
        path: 'src/components/RandomUser.tsx',
        content: `import { faker } from '@faker-js/faker';\nexport const name = faker.person.fullName();`
      }
    ]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('NP-MOCK-002');
    expect(findings[0]?.classification).toBe('MOCKED');
  });

  it('flags domain JSON datasets imported as backend replacement while ignoring i18n/config JSON', () => {
    const findings = runMockDetector([
      {
        path: 'src/data/orders.json',
        content: '[]',
        jsonData: [
          { id: '1', email: 'a@b.com', amount: 120, status: 'paid' },
          { id: '2', email: 'c@d.com', amount: 250, status: 'pending' }
        ]
      },
      {
        path: 'src/locales/en.json',
        role: 'config',
        content: '{}',
        jsonData: { welcome: 'Hello', logout: 'Sign out' }
      },
      {
        path: 'src/components/Orders.tsx',
        content: `import orders from '../data/orders.json';\nimport en from '../locales/en.json';\nexport const count = orders.length + en.welcome.length;`
      }
    ]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('NP-MOCK-003');
    expect(findings[0]?.evidence).toContain('orders.json');
  });

  it('does NOT flag mock imports or faker inside test or demo files', () => {
    const findings = runMockDetector([
      {
        path: 'src/__tests__/Users.test.tsx',
        role: 'test',
        content: `import { faker } from '@faker-js/faker';\nimport { mockUsers } from '../mocks/users';\nconsole.log(faker.person.fullName(), mockUsers);`
      },
      {
        path: 'src/demo/DemoView.tsx',
        role: 'demo',
        content: `import { mockUsers } from '../mocks/users';\nexport const Demo = () => mockUsers.length;`
      }
    ]);

    expect(findings).toHaveLength(0);
  });

  it('does NOT flag real database-backed API routes', () => {
    const findings = runMockDetector([
      {
        path: 'src/app/api/auth/login/route.ts',
        role: 'api',
        content: `
          export async function POST(req: Request) {
            const { email } = await req.json();
            const user = await db.users.findUnique({ where: { email } });
            return Response.json({ user });
          }
        `
      }
    ]);

    expect(findings).toHaveLength(0);
  });
});
