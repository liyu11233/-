export function createWorkspace() {
  return {
    products: [],
    accounts: [],
    samples: [],
    methodologies: [],
    generationBriefs: [],
    graphicPackages: [],
    videoMaterialPackages: [],
    videoFinishedPackages: [],
    formDrafts: {},
    updatedAt: new Date().toISOString()
  };
}

export function addProductProfile(workspace, product) {
  return updateCollection(workspace, "products", product);
}

export function addBenchmarkAccount(workspace, account) {
  return updateCollection(workspace, "accounts", account);
}

export function addContentSamples(workspace, samples) {
  return samples.reduce((nextWorkspace, sample) => updateCollection(nextWorkspace, "samples", sample), workspace);
}

export function addMethodology(workspace, methodology) {
  return updateCollection(workspace, "methodologies", methodology);
}

export function addGraphicPackage(workspace, graphicPackage) {
  return updateCollection(workspace, "graphicPackages", graphicPackage);
}

export function addVideoMaterialPackage(workspace, videoMaterialPackage) {
  return updateCollection(workspace, "videoMaterialPackages", videoMaterialPackage);
}

export function addVideoFinishedPackage(workspace, videoFinishedPackage) {
  return updateCollection(workspace, "videoFinishedPackages", videoFinishedPackage);
}

export function updateFormDraft(workspace, key, draft) {
  return {
    ...workspace,
    formDrafts: {
      ...(workspace.formDrafts ?? {}),
      [key]: {
        ...(workspace.formDrafts?.[key] ?? {}),
        ...draft
      }
    },
    updatedAt: new Date().toISOString()
  };
}

function updateCollection(workspace, key, entity) {
  const existing = workspace[key] ?? [];
  const nextCollection = existing.some((item) => item.id === entity.id)
    ? existing.map((item) => (item.id === entity.id ? { ...item, ...entity } : item))
    : [...existing, entity];

  return {
    ...workspace,
    [key]: nextCollection,
    updatedAt: new Date().toISOString()
  };
}
