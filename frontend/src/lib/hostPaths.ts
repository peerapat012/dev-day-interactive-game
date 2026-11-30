export const HOST_PATH = "/host";
export const QUIZ_HOST_PATH = "/quiz/host";
export const VOTELY_HOST_PATH = "/votely/host";

function matchesPath(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isHostPath(pathname: string): boolean {
  return matchesPath(pathname, HOST_PATH);
}

export function isQuizHostPath(pathname: string): boolean {
  return matchesPath(pathname, QUIZ_HOST_PATH);
}

export function isVotelyHostPath(pathname: string): boolean {
  return matchesPath(pathname, VOTELY_HOST_PATH);
}
