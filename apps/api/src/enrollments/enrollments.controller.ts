import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CreateEnrollmentDto } from './dto/create-enrollment.dto';
import { ListEnrollmentsQueryDto } from './dto/list-enrollments-query.dto';
import { TransferEnrollmentDto } from './dto/transfer-enrollment.dto';
import { UpdateEnrollmentDto } from './dto/update-enrollment.dto';
import { EnrollmentsService } from './enrollments.service';

@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Post()
  create(@Body() dto: CreateEnrollmentDto) { return this.enrollments.create(dto); }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) { return this.enrollments.getById(id); }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateEnrollmentDto) { return this.enrollments.update(id, dto); }

  @Post(':id/transfer')
  transfer(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: TransferEnrollmentDto) { return this.enrollments.transfer(id, dto); }
}

@Controller('class-groups/:id/enrollments')
export class ClassGroupEnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Get()
  list(@Param('id', new ParseUUIDPipe()) id: string, @Query() query: ListEnrollmentsQueryDto) {
    return this.enrollments.listByClassGroup(id, query);
  }
}

@Controller('students/:id/enrollments')
export class StudentEnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Get()
  list(@Param('id', new ParseUUIDPipe()) id: string, @Query() query: ListEnrollmentsQueryDto) {
    return this.enrollments.listByStudent(id, query);
  }
}
