import path from 'node:path';
import ts from 'typescript';
import type { FileEntry, ProjectImportEdge, ProjectIndex } from '../types/index.js';
import {
  analyzePersistenceSignals,
  buildLocalFunctionMap,
  getPosition,
  visitAst
} from './ast-utils.js';

const RESOLVABLE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'];

export function buildProjectIndex(
  rootPath: string,
  fileEntries: FileEntry[]
): ProjectIndex {
  const files = new Map<string, FileEntry>();
  for (const entry of fileEntries) {
    files.set(entry.relativePath, entry);
  }

  const importsByFile = new Map<string, ProjectImportEdge[]>();
  const importersByTarget = new Map<string, string[]>();
  const persistenceFiles = new Set<string>();
  const exportedPersistenceSymbols = new Map<string, Set<string>>();
  let hasApiOrDbLayer = false;

  for (const entry of fileEntries) {
    if (entry.role === 'api') {
      hasApiOrDbLayer = true;
    }

    if (!entry.sourceFile) continue;

    const edges: ProjectImportEdge[] = [];
    const sf = entry.sourceFile;
    const localFns = buildLocalFunctionMap(sf);
    const fileSignals = collectExportedPersistenceSymbols(sf, localFns);
    if (fileSignals.size > 0) {
      exportedPersistenceSymbols.set(entry.relativePath, fileSignals);
      persistenceFiles.add(entry.relativePath);
    } else {
      const wholeFileSignals = analyzePersistenceSignals(sf, sf, localFns);
      if (wholeFileSignals.hasNetworkCall || wholeFileSignals.hasStoragePersistence) {
        persistenceFiles.add(entry.relativePath);
      }
    }

    visitAst(sf, (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        const importedNames = extractImportedNames(node.importClause);
        const resolved = resolveImportPath(entry.relativePath, specifier, files);
        const pos = getPosition(sf, node);

        edges.push({
          fromFile: entry.relativePath,
          specifier,
          resolvedRelativePath: resolved,
          importedNames,
          line: pos.line
        });

        if (resolved) {
          const list = importersByTarget.get(resolved) ?? [];
          list.push(entry.relativePath);
          importersByTarget.set(resolved, list);
        }

        if (/^(prisma|@prisma\/client|drizzle-orm|@supabase\/supabase-js|mongoose|pg|mysql2)$/i.test(specifier)) {
          hasApiOrDbLayer = true;
        }
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0]!)
      ) {
        const specifier = node.arguments[0].text;
        const resolved = resolveImportPath(entry.relativePath, specifier, files);
        const pos = getPosition(sf, node);
        edges.push({
          fromFile: entry.relativePath,
          specifier,
          resolvedRelativePath: resolved,
          importedNames: [],
          line: pos.line
        });
        if (resolved) {
          const list = importersByTarget.get(resolved) ?? [];
          list.push(entry.relativePath);
          importersByTarget.set(resolved, list);
        }
      }
    });

    importsByFile.set(entry.relativePath, edges);
  }

  const project: ProjectIndex = {
    rootPath,
    files,
    importsByFile,
    importersByTarget,
    persistenceFiles,
    exportedPersistenceSymbols,
    hasApiOrDbLayer
  };

  // Incremental multi-hop propagation (up to 4 passes) only across importers of newly discovered persistence targets
  let frontier = new Set<string>(persistenceFiles);
  for (let pass = 0; pass < 4 && frontier.size > 0; pass++) {
    const candidates = new Set<string>();
    for (const target of frontier) {
      for (const importer of importersByTarget.get(target) ?? []) {
        candidates.add(importer);
      }
    }
    const nextFrontier = new Set<string>();

    for (const relPath of candidates) {
      const entry = files.get(relPath);
      if (!entry?.sourceFile) continue;
      const sf = entry.sourceFile;
      const localFns = buildLocalFunctionMap(sf);
      const crossFile = { filePath: entry.relativePath, project };

      const existing = exportedPersistenceSymbols.get(entry.relativePath) ?? new Set<string>();
      const beforeSize = existing.size;
      const wasFilePers = persistenceFiles.has(entry.relativePath);

      for (const stmt of sf.statements) {
        if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
          const resolved = resolveImportPath(entry.relativePath, stmt.moduleSpecifier.text, files);
          if (resolved) {
            const targetSyms = exportedPersistenceSymbols.get(resolved);
            if (targetSyms && targetSyms.size > 0) {
              if (!stmt.exportClause) {
                for (const sym of targetSyms) existing.add(sym);
              } else if (ts.isNamedExports(stmt.exportClause)) {
                for (const el of stmt.exportClause.elements) {
                  const origName = (el.propertyName ?? el.name).text;
                  if (targetSyms.has(origName)) {
                    existing.add(el.name.text);
                  }
                }
              }
            }
          }
        }
      }

      const discovered = collectExportedPersistenceSymbols(sf, localFns, crossFile);
      for (const sym of discovered) {
        existing.add(sym);
      }

      if (existing.size > beforeSize) {
        exportedPersistenceSymbols.set(entry.relativePath, existing);
        persistenceFiles.add(entry.relativePath);
        nextFrontier.add(entry.relativePath);
      }

      if (!wasFilePers && !persistenceFiles.has(entry.relativePath)) {
        const fileSignals = analyzePersistenceSignals(sf, sf, localFns, undefined, new Set(), crossFile);
        if (fileSignals.hasNetworkCall || fileSignals.hasStoragePersistence) {
          persistenceFiles.add(entry.relativePath);
          nextFrontier.add(entry.relativePath);
        }
      }
    }

    frontier = nextFrontier;
  }

  return project;
}

function collectExportedPersistenceSymbols(
  sf: ts.SourceFile,
  localFns: ReturnType<typeof buildLocalFunctionMap>,
  crossFile?: { filePath: string; project: ProjectIndex }
): Set<string> {
  const symbols = new Set<string>();

  for (const stmt of sf.statements) {
    const isExported =
      ts.canHaveModifiers(stmt) &&
      Boolean(ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));

    if (ts.isFunctionDeclaration(stmt) && isExported && stmt.name) {
      const signals = analyzePersistenceSignals(stmt, sf, localFns, undefined, new Set(), crossFile);
      if (signals.hasNetworkCall || signals.hasStoragePersistence) {
        symbols.add(stmt.name.text);
      }
    } else if (ts.isVariableStatement(stmt) && isExported) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const signals = analyzePersistenceSignals(
            decl.initializer,
            sf,
            localFns,
            undefined,
            new Set(),
            crossFile
          );
          if (signals.hasNetworkCall || signals.hasStoragePersistence) {
            symbols.add(decl.name.text);
          }
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      const signals = analyzePersistenceSignals(stmt.expression, sf, localFns, undefined, new Set(), crossFile);
      if (signals.hasNetworkCall || signals.hasStoragePersistence) {
        symbols.add('default');
      }
    }
  }

  return symbols;
}

function extractImportedNames(clause: ts.ImportClause | undefined): string[] {
  if (!clause) return [];
  const names: string[] = [];
  if (clause.name) {
    names.push(clause.name.text);
  }
  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      names.push(clause.namedBindings.name.text);
    } else if (ts.isNamedImports(clause.namedBindings)) {
      for (const spec of clause.namedBindings.elements) {
        names.push(spec.name.text);
        if (spec.propertyName) {
          names.push(spec.propertyName.text);
        }
      }
    }
  }
  return names;
}

export function resolveImportPath(
  fromRelativePath: string,
  specifier: string,
  files: Map<string, FileEntry>
): string | undefined {
  let candidateBase: string | undefined;

  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const dir = path.posix.dirname(fromRelativePath);
    candidateBase = path.posix.normalize(path.posix.join(dir, specifier));
  } else if (specifier.startsWith('@/')) {
    const stripped = specifier.slice(2);
    // Try both src/<path> and <path>
    const srcCandidate = `src/${stripped}`;
    const directCandidate = stripped;
    return (
      matchCandidate(srcCandidate, files) ?? matchCandidate(directCandidate, files)
    );
  } else if (specifier.startsWith('~/')) {
    const stripped = specifier.slice(2);
    return matchCandidate(`src/${stripped}`, files) ?? matchCandidate(stripped, files);
  } else {
    return undefined;
  }

  return matchCandidate(candidateBase, files);
}

function matchCandidate(
  candidateBase: string,
  files: Map<string, FileEntry>
): string | undefined {
  if (files.has(candidateBase)) {
    return candidateBase;
  }
  for (const ext of RESOLVABLE_EXTENSIONS) {
    if (files.has(`${candidateBase}${ext}`)) {
      return `${candidateBase}${ext}`;
    }
  }
  for (const ext of RESOLVABLE_EXTENSIONS) {
    if (files.has(`${candidateBase}/index${ext}`)) {
      return `${candidateBase}/index${ext}`;
    }
  }
  return undefined;
}
