import type { ListClassesQuery } from '@halfacre/contracts';
import type { ClassesCapability as Contract } from '../public.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { ClassesService } from '../services/service.js';
export class ClassesCapability implements Contract {
  constructor(private readonly service: ClassesService) {}
  listOwnedClasses(ownerId: string, query: ListClassesQuery) {
    return this.service.listClasses(ownerId, query);
  }
  getOwnedRoster(context: OperationContext | undefined, ownerId: string, classId: string) {
    return this.service.getOwnedRoster(context, ownerId, classId);
  }
}
