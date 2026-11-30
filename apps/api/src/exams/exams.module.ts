import { Module } from '@nestjs/common';
import { PermissionsModule } from '../permissions/permissions.module';
import { StudentSelfModule } from '../student-self/student-self.module';
import { ExamAttemptsService } from './exam-attempts.service';
import { ExamEligibilityService } from './exam-eligibility.service';
import { ExamGradingService } from './exam-grading.service';
import { ExamMonitoringService } from './exam-monitoring.service';
import { ExamsController } from './exams.controller';
import { ExamsService } from './exams.service';
import { StudentExamsController } from './student-exams.controller';

@Module({
  imports: [PermissionsModule, StudentSelfModule],
  controllers: [ExamsController, StudentExamsController],
  providers: [ExamsService, ExamAttemptsService, ExamMonitoringService, ExamEligibilityService, ExamGradingService],
})
export class ExamsModule {}
