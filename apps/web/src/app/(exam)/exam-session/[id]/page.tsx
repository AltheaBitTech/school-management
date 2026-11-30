'use client';

import { useParams } from 'next/navigation';
import { ExamRunner } from '@/components/exams/ExamRunner';

export default function ExamSessionPage() {
  const { id } = useParams<{ id: string }>();
  return <ExamRunner examId={id} />;
}
