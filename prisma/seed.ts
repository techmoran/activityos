import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const instructorNames = [
  ['Asha', 'Rao'], ['Meera', 'Shah'], ['Nina', 'Desai'], ['Priya', 'Nair']
];
const studentNames = [
  ['Maya', 'Patel'], ['Arjun', 'Mehta'], ['Leela', 'Shah'], ['Rohan', 'Rao'], ['Anika', 'Desai'],
  ['Kabir', 'Nair'], ['Tara', 'Kapoor'], ['Dev', 'Iyer'], ['Sana', 'Kulkarni'], ['Ishan', 'Menon'],
  ['Diya', 'Joshi'], ['Neel', 'Verma'], ['Aarav', 'Pillai'], ['Ira', 'Bose'], ['Vihaan', 'Gupta'],
  ['Kavya', 'Srinivasan'], ['Reyansh', 'Malhotra'], ['Anaya', 'Chopra'], ['Advik', 'Reddy'], ['Myra', 'Banerjee'],
  ['Aanya', 'Mukherjee'], ['Neil', 'Fernandes'], ['Riya', 'Sethi'], ['Samir', 'Khanna'], ['Ishita', 'Raman']
];

async function main(): Promise<void> {
  const organization = await prisma.organization.upsert({
    where: { slug: 'demo-dance-academy' },
    update: { name: 'Demo Dance Academy' },
    create: { name: 'Demo Dance Academy', slug: 'demo-dance-academy' }
  });

  await prisma.$transaction(async (tx) => {
    await tx.enrollment.deleteMany({ where: { organizationId: organization.id } });
    await tx.student.deleteMany({ where: { organizationId: organization.id } });
    await tx.classGroup.deleteMany({ where: { organizationId: organization.id } });
    await tx.instructor.deleteMany({ where: { organizationId: organization.id } });

    const instructors = await Promise.all(instructorNames.map(([firstName, lastName]) =>
      tx.instructor.create({ data: { organizationId: organization.id, firstName, lastName } })
    ));
    const groups = await Promise.all([
      tx.classGroup.create({ data: { organizationId: organization.id, instructorId: instructors[0].id, name: 'Bharatanatyam · Beginners', description: 'Foundations, rhythm, and expressive movement.', capacity: 16 } }),
      tx.classGroup.create({ data: { organizationId: organization.id, instructorId: instructors[1].id, name: 'Bharatanatyam · Intermediate', description: 'Technique and choreography for continuing students.', capacity: 18 } }),
      tx.classGroup.create({ data: { organizationId: organization.id, instructorId: instructors[2].id, name: 'Contemporary Dance', description: 'Creative movement and contemporary technique.', capacity: 20 } })
    ]);

    for (const [index, [firstName, lastName]] of studentNames.entries()) {
      const student = await tx.student.create({
        data: {
          organizationId: organization.id, firstName, lastName,
          email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@example.test`,
          phone: `555-01${String(index).padStart(2, '0')}`,
          createdAt: new Date(Date.now() - index * 86_400_000)
        }
      });
      const primaryGroup = groups[index % groups.length];
      await tx.enrollment.create({ data: { organizationId: organization.id, studentId: student.id, classGroupId: primaryGroup.id } });
      if (index % 4 === 0) {
        const secondaryGroup = groups[(index + 1) % groups.length];
        await tx.enrollment.create({ data: { organizationId: organization.id, studentId: student.id, classGroupId: secondaryGroup.id } });
      }
    }
  });

  console.info(`Seeded ${organization.name}: ${studentNames.length} students, 4 instructors, 3 class groups.`);
}

main()
  .catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(async () => prisma.$disconnect());
