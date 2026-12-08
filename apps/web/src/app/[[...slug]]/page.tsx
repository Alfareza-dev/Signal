'use client';

import React, { useMemo } from 'react';
import { useParams } from 'next/navigation';
import { SignalWorkspaceApp } from '@/components/SignalWorkspaceApp';

export default function CatchAllWorkspaceRoute() {
  const params = useParams<{ slug?: string | string[] }>();
  const rawSlug = params?.slug;
  const slugKey = Array.isArray(rawSlug)
    ? rawSlug.join('/')
    : typeof rawSlug === 'string'
    ? rawSlug
    : '';
  const slugArray = useMemo(
    () => (slugKey ? slugKey.split('/') : []),
    [slugKey]
  );

  return <SignalWorkspaceApp initialSlug={slugArray} />;
}
