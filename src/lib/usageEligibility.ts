// Only classify the current authenticated session. Never enumerate Firebase users.
export function eligibleMember(uid: string, email: string | undefined, verified: boolean,
  owner: boolean, exclusions: string) {
  if (!verified || !email || owner || exclusions.split(/[\s,]+/).includes(uid)) return false;
  const [name, domain] = email.toLowerCase().split("@");
  if (!domain || /(^|\.)(example\.(com|net|org)|example|invalid|test|localhost)$/.test(domain)) return false;
  if (/^(trial|qa|test|staging|codex|e2e)-/i.test(uid)) return false;
  return !/(^|[+._-])(test(er|ing)?|qa|e2e|codex|smoke|staging|fixture|demo)(\d|[+._-]|$)/.test(name);
}
