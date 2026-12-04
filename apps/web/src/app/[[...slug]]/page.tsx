'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { SignalWorkspaceApp } from '@/components/SignalWorkspaceApp';

export default function CatchAllWorkspaceRoute() {
  const params = useParams<{ slug?: string | string[] }>();
  const rawSlug = params?.slug;
  const slugArray = Array.isArray(rawSlug)
    ? rawSlug
    : typeof rawSlug === 'string'
    ? [rawSlug]
    : [];

  return <SignalWorkspaceApp initialSlug={slugArray} />;
}
