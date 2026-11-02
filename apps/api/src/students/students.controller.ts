import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CreateStudentDto } from './dto/create-student.dto';
import { StudentsService } from './students.service';

@Controller('students')
export class StudentsController {
  constructor(private readonly studentsService: StudentsService) {}

  @Get()
  list() { return this.studentsService.list(); }

  @Get(':id')
  getById(@Param('id', new ParseUUIDPipe()) id: string) { return this.studentsService.getById(id); }

  @Post()
  create(@Body() dto: CreateStudentDto) { return this.studentsService.create(dto); }
}
