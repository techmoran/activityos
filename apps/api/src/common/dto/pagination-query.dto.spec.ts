import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
import { ListStudentsQueryDto } from '../../students/dto/list-students-query.dto';
import { ListClassGroupsQueryDto } from '../../class-groups/dto/list-class-groups-query.dto';
import { ListInstructorsQueryDto } from '../../instructors/dto/list-instructors-query.dto';

describe('Directory pagination query validation', () => {
  it.each([
    [ListStudentsQueryDto, {}],
    [ListClassGroupsQueryDto, {}],
    [ListInstructorsQueryDto, {}]
  ])('applies page 1, size 25 and ascending sort defaults', async (Dto, values) => {
    const query = plainToInstance(Dto as ClassConstructor<ListStudentsQueryDto>, values);
    expect(query).toMatchObject({ page: 1, pageSize: 25, sortOrder: 'asc' });
    expect(await validate(query)).toHaveLength(0);
  });

  it.each([
    ['page=0', { page: '0' }],
    ['non-numeric page', { page: 'many' }],
    ['unsupported page size', { pageSize: '100' }],
    ['non-numeric page size', { pageSize: 'x' }],
    ['unsupported sort direction', { sortOrder: 'sideways' }],
    ['unsupported student sort field', { sortBy: 'email' }]
  ])('rejects %s', async (_description, values) => {
    const query = plainToInstance(ListStudentsQueryDto, values);
    expect(await validate(query)).not.toHaveLength(0);
  });

  it('rejects entity-specific unsupported sort fields', async () => {
    const group = plainToInstance(ListClassGroupsQueryDto, { sortBy: 'instructorId' });
    const instructor = plainToInstance(ListInstructorsQueryDto, { sortBy: 'email' });
    expect(await validate(group)).not.toHaveLength(0);
    expect(await validate(instructor)).not.toHaveLength(0);
  });

  it('accepts page sizes 10, 25 and 50 and transforms numeric query values', async () => {
    for (const pageSize of [10, 25, 50]) {
      const query = plainToInstance(ListStudentsQueryDto, { page: '3', pageSize: String(pageSize), sortOrder: 'DESC' });
      expect(query.page).toBe(3);
      expect(query.pageSize).toBe(pageSize);
      expect(query.sortOrder).toBe('desc');
      expect(await validate(query)).toHaveLength(0);
    }
  });
});
