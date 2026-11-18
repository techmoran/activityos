import 'reflect-metadata';
import { validateSync } from 'class-validator';
import { ListStudentsQueryDto } from '../students/dto/list-students-query.dto';
import { ListInstructorsQueryDto } from '../instructors/dto/list-instructors-query.dto';
import { ListClassGroupsQueryDto } from '../class-groups/dto/list-class-groups-query.dto';
import { StudentsService } from '../students/students.service';
import { InstructorsService } from '../instructors/instructors.service';
import { ClassGroupsService } from '../class-groups/class-groups.service';
const id='f81d4fae-7dec-11d0-a765-00a0c91e6bf6';
describe('Exact ID hydration through existing read-only entity lookups',()=>{
  it.each([ListStudentsQueryDto,ListInstructorsQueryDto,ListClassGroupsQueryDto])('validates optional exact IDs without changing old query defaults (%p)',Dto=>{
    expect(validateSync(Object.assign(new Dto(),{}))).toHaveLength(0);
    expect(validateSync(Object.assign(new Dto(),{id}))).toHaveLength(0);
    expect(validateSync(Object.assign(new Dto(),{id:'not-a-uuid'})).some(e=>e.property==='id')).toBe(true);
  });
  it.each(['student','instructor','classGroup'] as const)('retains organization and status scope for %s lookup',async model=>{
    const tx={ [model]:{findMany:jest.fn().mockResolvedValue([]),count:jest.fn().mockResolvedValue(0)} };
    const prisma={$transaction:jest.fn(async(work:any)=>work(tx))};const org={getId:jest.fn().mockResolvedValue('tenant')};
    const Service=model==='student'?StudentsService:model==='instructor'?InstructorsService:ClassGroupsService;
    const mirrors={synchronizeCurrentMirrors:jest.fn()};const service=new Service(prisma as any,org as any,mirrors as any);
    await service.lookup({id,pageSize:25,status:'ACTIVE'});
    const args=tx[model].findMany.mock.calls[0][0];expect(args.where).toMatchObject({id,organizationId:'tenant',status:'ACTIVE'});expect(args.take).toBe(25);
    expect(mirrors.synchronizeCurrentMirrors).not.toHaveBeenCalled();
  });
});
