/** Basic structural validation of an opened project file. Returns problems (empty = ok). Shared by the app and the CLI. */
export function validateProjectFile(p: any): string[] {
  const errs: string[] = [];
  if (!p || typeof p !== 'object') return ['Not a JSON object'];
  if (p.schemaVersion === undefined) errs.push('No schemaVersion: this does not look like a Satsheet project');
  else if (p.schemaVersion !== 1) errs.push(`Unsupported schemaVersion ${p.schemaVersion}`);
  if (!Array.isArray(p.components)) errs.push('Missing components');
  else if (p.components.filter((c: any) => c.parentId === null).length !== 1) errs.push('Project must have exactly one root component');
  for (const k of ['properties', 'modes', 'parameters', 'groundStations', 'links', 'requirements']) {
    if (!Array.isArray(p[k])) errs.push(`Missing ${k}`);
  }
  if (!p.orbit) errs.push('Missing orbit');
  if (!p.power) errs.push('Missing power');
  if (!p.data) errs.push('Missing data');
  return errs;
}
