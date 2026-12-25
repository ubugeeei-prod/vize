export interface NativeBinding {
  parseArt: (
    source: string,
    options?: { filename?: string },
  ) => {
    filename: string;
    metadata: {
      title: string;
      description?: string;
      component?: string;
      category?: string;
      tags: string[];
      status: string;
      order?: number;
    };
    variants: Array<{
      name: string;
      template: string;
      isDefault: boolean;
      skipVrt: boolean;
    }>;
    hasScriptSetup: boolean;
    hasScript: boolean;
    styleCount: number;
  };
  artToCsf: (
    source: string,
    options?: { filename?: string },
  ) => {
    code: string;
    filename: string;
  };
  generateArtPalette?: (
    source: string,
    artOptions?: { filename?: string },
    paletteOptions?: { inferOptions?: boolean; groupByType?: boolean },
  ) => {
    title: string;
    controls: Array<{
      name: string;
      control: string;
      defaultValue?: unknown;
      description?: string;
      required: boolean;
      options: Array<{ label: string; value: unknown }>;
      range?: { min: number; max: number; step?: number };
      group?: string;
    }>;
    groups: string[];
    json: string;
    typescript: string;
  };
  generateArtDoc?: (
    source: string,
    artOptions?: { filename?: string },
    docOptions?: {
      includeSource?: boolean;
      includeTemplates?: boolean;
      includeMetadata?: boolean;
    },
  ) => {
    markdown: string;
    filename: string;
    title: string;
    category?: string;
    variantCount: number;
  };
  generateArtCatalog?: (
    sources: string[],
    docOptions?: {
      includeSource?: boolean;
      includeTemplates?: boolean;
      includeMetadata?: boolean;
    },
  ) => {
    markdown: string;
    filename: string;
    componentCount: number;
    categories: string[];
    tags: string[];
  };
  parseDesignTokensFromPath: (path: string) => unknown;
  flattenDesignTokenCategories: (categories: unknown) => unknown[];
  generateDesignTokensMarkdown: (categories: unknown, generatedAt?: string) => string;
  analyzeSfc?: (
    source: string,
    options?: { filename?: string },
  ) => {
    props: Array<{
      name: string;
      type: string;
      required: boolean;
      default_value?: unknown;
    }>;
    emits: string[];
  };
  generateVariants?: (
    componentPath: string,
    props: Array<{
      name: string;
      propType: string;
      required: boolean;
      defaultValue?: unknown;
    }>,
    config?: {
      maxVariants?: number;
      includeDefault?: boolean;
      includeBooleanToggles?: boolean;
      includeEnumVariants?: boolean;
      includeBoundaryValues?: boolean;
      includeEmptyStrings?: boolean;
    },
  ) => {
    variants: Array<{
      name: string;
      isDefault: boolean;
      props: Record<string, unknown>;
      description?: string;
    }>;
    artFileContent: string;
    componentName: string;
  };
}

export interface ArtInfo {
  path: string;
  title: string;
  description?: string;
  component?: string;
  category?: string;
  tags: string[];
  status: string;
  order?: number;
  variantCount: number;
  variantNames: string[];
  defaultVariant?: string;
}

export interface ServerContext {
  projectRoot: string;
  loadNative: () => NativeBinding;
  scanArtFiles: () => Promise<Map<string, ArtInfo>>;
  resolveTokensPath: () => Promise<string | null>;
}
