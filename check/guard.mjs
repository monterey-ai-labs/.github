// Everyone's agents read these files or run what is in them, so nobody can
// change them without a person looking.
export const guarded = (files) =>
  files.find((f) => /(^|\/)(\.[^/]|(agents|claude|gemini|copilot-instructions)[^/]*\.md$|package\.json$|.*\.(sh|command|bat|ps1)$)/i.test(f))
export const guardedWhy = (f) => f + ' tells other people’s computers what to do, so a person has to approve that part. Take it out to go live now.'
