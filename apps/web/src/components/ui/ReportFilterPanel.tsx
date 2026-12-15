'use client';

import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { useState, type ReactNode } from 'react';

interface ReportFilterPanelProps {
  children: ReactNode;
  title?: string;
  appliedCount?: number;
}

export function ReportFilterPanel({
  children,
  title = 'Filters',
  appliedCount = 0,
}: ReportFilterPanelProps) {
  const theme = useTheme();
  const isNarrow = useMediaQuery(theme.breakpoints.down('md'));
  const [open, setOpen] = useState(false);
  const summary =
    appliedCount > 0 ? `${title} (${appliedCount} applied)` : title;

  if (isNarrow) {
    return (
      <Accordion
        expanded={open}
        onChange={(_, next) => setOpen(next)}
        variant="outlined"
        disableGutters
      >
        <AccordionSummary expandIcon={<ExpandMoreOutlined />}>
          <Typography variant="subtitle2">{summary}</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={2}>{children}</Stack>
        </AccordionDetails>
      </Accordion>
    );
  }

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="subtitle2" color="text.secondary">
            {summary}
          </Typography>
          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
            {children}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
