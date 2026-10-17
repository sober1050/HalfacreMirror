import type { ListClassesQuery, RandomRollCallStudent } from '@halfacre/contracts';
import type { ClassesCapability } from '../../classes/public.js';

export class RandomRollCallService {
  constructor(private readonly classes: ClassesCapability) {}
  listClasses(ownerId: string, query: ListClassesQuery) {
    return this.classes.listOwnedClasses(ownerId, query);
  }
  async listStudents(ownerId: string, classId: string): Promise<RandomRollCallStudent[]> {
    const { students } = await this.classes.getOwnedRoster(undefined, ownerId, classId);
    return students.map(({ id, name, studentNumber }) => ({ id, name, studentNumber }));
  }
}
