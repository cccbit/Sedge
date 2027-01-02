export const core = {
  platform: {
    revealInFileManager: {
      windows: 'Reveal in File Explorer',
      macos: 'Reveal in Finder',
      linux: 'Show in File Manager',
    },
  },
  themes: {
    modernClean: {
      name: 'Modern Clean',
      description:
        'High-signal modern sans-serif typography inspired by Lark Docs and Linear, ideal for technical notes and specs.',
    },
    craftPaper: {
      name: 'Warm Paper',
      description:
        'Paper-like breathing room inspired by Craft, with a warm canvas and card-style quotes for deep thinking.',
    },
    obsidianMinimal: {
      name: 'Minimal Knowledge',
      description:
        'Compact high-density layout with crisp heading hierarchy, highlighting backlinks, tags, and inline code.',
    },
    editorialSerif: {
      name: 'Editorial Serif',
      description:
        'Screen-tuned serif typography with generous line spacing for book-like long-form reading and notes.',
    },
    customDefaultName: 'Custom Document Theme',
    customDefaultDescription: 'Custom typography theme based on "{{baseName}}"',
  },
  paths: {
    untitledFallback: 'Untitled',
    errors: {
      nullByte: 'Invalid null-byte path: {{input}}',
      absoluteDrive: 'Invalid absolute drive path: {{input}}',
      parentSegment: 'Invalid path segment "..": {{input}}',
    },
  },
  templates: {
    board: {
      welcomeText: 'Double-click to add sticky notes, shapes, and smart connectors.',
    },
    mindmap: {
      branch1: 'Core Goals',
      branch2: 'Key Breakdown',
    },
    database: {
      colTitle: 'Text',
      colStatus: 'Select',
      optTodo: 'To Do',
      optDoing: 'In Progress',
      optDone: 'Done',
      colDate: 'Date',
      viewTable: 'Table',
      viewBoard: 'Status Board',
    },
  },
  sort: {
    label: {
      manual: 'Manual Order',
      nameAsc: 'Name (A → Z)',
      nameDesc: 'Name (Z → A)',
      updatedAsc: 'Oldest Modified',
      updatedDesc: 'Recently Modified',
      createdAsc: 'Oldest Created',
      createdDesc: 'Newest Created',
      kindAsc: 'Type',
      kindDesc: 'Type (Reverse)',
    },
    shortLabel: {
      manual: 'Manual',
      nameAsc: 'Name A→Z',
      nameDesc: 'Name Z→A',
      updatedAsc: 'Oldest Modified',
      updatedDesc: 'Recently Modified',
      createdAsc: 'Oldest Created',
      createdDesc: 'Newest Created',
      kindAsc: 'By Type',
      kindDesc: 'Type (Rev)',
    },
  },
  dataApi: {
    errors: {
      disabled: 'Workspace AI / external data access is not enabled',
      cloudNotAllowed: 'External cloud AI transmission of local notes is not authorized',
      invalidPath: 'Invalid path format ({{path}})',
      pathDenied: 'Path is within a denied scope ({{prefix}})',
      notInAllowlist: 'Path is not in the authorized allowlist',
      policyDeniedFallback: 'Path access denied by policy',
      accessDenied: 'Data access denied by security guard: {{reason}}',
      unknownContentKind: 'Unrecognized document content type: {{path}}',
    },
    semantic: {
      sectionPrefix: '[Section] {{title}}',
      docRefPrefix: '[Doc Ref] {{title}}',
      notePrefix: 'Note: {{note}}',
    },
  },
  migration: {
    errors: {
      invalidSchemaVersion: 'Format "{{format}}" has an invalid schemaVersion: {{version}}',
      missingStep: 'Missing migration step for format "{{format}}" from v{{version}}',
      invalidTargetVersion:
        'Migration step v{{fromVersion}} -> v{{toVersion}} for format "{{format}}" returned an invalid version v{{actualVersion}}',
    },
  },
  sync: {
    errors: {
      syncInProgress: 'A sync task is already in progress. Please wait for it to finish and try again.',
      nonCanonicalPath: 'Remote or local store contains a non-canonical path: {{path}}',
      unsafePathRejected: 'Refused to sync unsafe path: {{error}}',
      remoteMissing404:
        'Remote manifest lists this file, but download returned 404. Aborted this item to prevent accidental deletion.',
      manifestMissingSchemaVersion: 'Corrupted remote sync manifest: missing valid schemaVersion',
      manifestUnsupportedVersion:
        'Remote sync manifest version (v{{version}}) is newer than supported (v1). Overwrite rejected to protect data.',
      manifestMissingEntries: 'Corrupted remote sync manifest: missing entries index',
      webdavMkcolFailed: 'Failed to create WebDAV directory ({{label}}): HTTP {{status}}',
      webdavUnexpectedResponse: 'Unexpected WebDAV response: HTTP {{status}} {{statusText}}',
      webdavNetworkError: 'WebDAV network request failed: {{error}}',
      webdavFetchManifestFailed: 'Failed to fetch WebDAV sync manifest: HTTP {{status}}',
      webdavWriteManifestFailed: 'Failed to write WebDAV sync manifest: HTTP {{status}}',
      webdavDownloadFailed: 'Failed to download WebDAV file ({{path}}): HTTP {{status}}',
      webdavUploadFailed: 'Failed to upload WebDAV file ({{path}}): HTTP {{status}}',
      webdavDeleteFailed: 'Failed to delete WebDAV file ({{path}}): HTTP {{status}}',
      s3AuthOrBucketFailed: 'S3 authentication or bucket access failed: HTTP {{status}}',
      s3ConnectionError: 'S3 connection error: {{error}}',
      s3FetchManifestFailed: 'Failed to fetch S3 sync manifest: HTTP {{status}}',
      s3WriteManifestFailed: 'Failed to write S3 sync manifest: HTTP {{status}}',
      s3DownloadFailed: 'Failed to download S3 file ({{path}}): HTTP {{status}}',
      s3UploadFailed: 'Failed to upload S3 file ({{path}}): HTTP {{status}}',
      s3DeleteFailed: 'Failed to delete S3 file ({{path}}): HTTP {{status}}',
    },
    messages: {
      webdavConnected: 'WebDAV connected (HTTP {{status}})',
      s3Connected: 'S3 storage connected (HTTP {{status}})',
    },
  },
} as const;
