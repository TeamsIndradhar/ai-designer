/**
 * Query-key factory (docs/architecture/frontend-guidelines.md). Tenant data keys ALWAYS start with
 * ['org', organizationId, …] so switching organization can never show another tenant's cache, and
 * `queryClient.removeQueries({ queryKey: queryKeys.org(orgId).all })` clears one tenant.
 */
export const queryKeys = {
  session: {
    me: () => ['session', 'me'] as const,
  },
  /** The signed-in user's own security settings (I08). */
  security: {
    mfa: () => ['security', 'mfa'] as const,
    sessions: () => ['security', 'sessions'] as const,
  },
  /** Organizations of the signed-in user (dropped with other user data on sign-in/out). */
  myOrgs: () => ['orgs', 'mine'] as const,
  /** The admin panel (ADR-133): across organizations, so outside their keys. */
  admin: {
    all: ['admin'] as const,
    organizations: (q: string) => ['admin', 'organizations', q] as const,
    members: (organizationId: string) => ['admin', 'members', organizationId] as const,
    users: (q: string) => ['admin', 'users', q] as const,
  },
  system: {
    all: ['system'] as const,
    readiness: () => ['system', 'readiness'] as const,
    liveness: () => ['system', 'liveness'] as const,
  },
  org: (organizationId: string) => {
    const all = ['org', organizationId] as const;
    return {
      all,
      detail: () => [...all, 'detail'] as const,
      members: () => [...all, 'members'] as const,
      invitations: () => [...all, 'invitations'] as const,
      roles: () => [...all, 'roles'] as const,
      securityPolicy: () => [...all, 'security-policy'] as const,
      auditEvents: (filters: Record<string, unknown>) => [...all, 'audit-events', filters] as const,
      myPermissions: () => [...all, 'my-permissions'] as const,
      effectivePermissions: (membershipId: string) =>
        [...all, 'effective-permissions', membershipId] as const,
      assets: (filters?: Record<string, unknown>) => [...all, 'assets', filters ?? {}] as const,
      asset: (assetId: string) => [...all, 'asset', assetId] as const,
      projects: (params?: Record<string, unknown>) => [...all, 'projects', params ?? {}] as const,
      project: (projectId: string) => [...all, 'project', projectId] as const,
      artifacts: (filters?: Record<string, unknown>) =>
        [...all, 'artifacts', filters ?? {}] as const,
      artifact: (artifactId: string) => [...all, 'artifact', artifactId] as const,
      patternLibrary: (filters?: Record<string, unknown>) =>
        [...all, 'pattern-library', filters ?? {}] as const,
      artifactRenderInfo: (ids: readonly string[]) =>
        [...all, 'artifact-render-info', [...ids].sort().join(',')] as const,
      whereUsed: (artifactId: string) => [...all, 'artifact', artifactId, 'where-used'] as const,
      projectDesigns: (projectId: string) => [...all, 'project', projectId, 'designs'] as const,
      design: (designId: string) => [...all, 'design', designId] as const,
      workingCopy: (designId: string) => [...all, 'design', designId, 'working-copy'] as const,
      revisions: (designId: string) => [...all, 'design', designId, 'revisions'] as const,
      revision: (revisionId: string) => [...all, 'revision', revisionId] as const,
      validation: (designId: string, target: string) =>
        [...all, 'design', designId, 'validation', target] as const,
      operations: (designId: string) => [...all, 'design', designId, 'operations'] as const,
      editorState: (designId: string) => [...all, 'design', designId, 'editor-state'] as const,
      aiStatus: () => [...all, 'ai-status'] as const,
      aiSettings: () => [...all, 'ai-settings'] as const,
      /** AI jobs overview (ADR-089). */
      jobs: () => [...all, 'jobs'] as const,
      jobActivity: (jobId: string) => [...all, 'jobs', jobId, 'activity'] as const,
      /** Photo, fabric and material libraries (ADR-125). */
      libraryItems: (filters?: Record<string, unknown>) =>
        [...all, 'library-items', ...(filters ? [filters] : [])] as const,
      sizeCharts: () => [...all, 'size-charts'] as const,
      analysis: (analysisId: string) => [...all, 'analysis', analysisId] as const,
      techPacks: (designId: string) => [...all, 'design', designId, 'techpacks'] as const,
      techPack: (techPackId: string) => [...all, 'techpack', techPackId] as const,
      looks: (designId: string) => [...all, 'design', designId, 'looks'] as const,
      /** Save points (R2, ADR-094). */
      savePoints: (designId: string) => [...all, 'design', designId, 'save-points'] as const,
      patternEdits: (designId: string) => [...all, 'design', designId, 'pattern-edits'] as const,
      /** Conversations with the AI about a design (ADR-131); with an id, one's messages. */
      conversations: (designId: string, id?: string) =>
        [...all, 'design', designId, 'conversations', ...(id ? [id] : [])] as const,
      /** Progress and calls of one AI run (ADR-088). */
      aiActivity: (kind: string, id: string) => [...all, 'ai-activity', kind, id] as const,
      compare: (designId: string, from: string, to: string) =>
        [...all, 'design', designId, 'compare', from, to] as const,
    };
  },
};
