import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CreateStudentDto } from './dto/create-student.dto';
import { ListStudentsQueryDto } from './dto/list-students-query.dto';
import { UpdateStudentDto } from './dto/update-student.dto';
import { StudentsService } from './students.service';

@Controller('students')
export class StudentsController {
  constructor(private readonly studentsService: StudentsService) {}

  @Get('lookup')
  lookup(@Query() query: ListStudentsQueryDto) { return this.studentsService.lookup(query); }

  @Get()
  list(@Query() query: ListStudentsQueryDto) { return this.studentsService.list(query); }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) { return this.studentsService.getById(id); }

  @Post()
  create(@Body() dto: CreateStudentDto) { return this.studentsService.create(dto); }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateStudentDto) {
    return this.studentsService.update(id, dto);
  }
}
