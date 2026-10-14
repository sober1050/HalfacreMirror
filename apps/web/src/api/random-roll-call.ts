export const randomClassesPath = '/random-roll-call/classes';
export const randomStudentsPath = (classId: string) =>
  `${randomClassesPath}/${encodeURIComponent(classId)}/students`;
