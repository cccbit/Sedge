export const core = {
  platform: {
    revealInFileManager: {
      windows: '在文件资源管理器中显示',
      macos: '在访达中显示',
      linux: '在文件管理器中显示',
    },
  },
  themes: {
    modernClean: {
      name: '现代清爽',
      description: '借鉴飞书文档与 Linear 的高信噪比现代无衬线排版，适合日常技术笔记与方案编写。',
    },
    craftPaper: {
      name: '温润纸笺',
      description: '借鉴 Craft 的纸张呼吸感，采用柔和暖纸色底与卡片式引用，适合深度思考与灵感整理。',
    },
    obsidianMinimal: {
      name: '极简知识库',
      description: '高密度紧凑排版与鲜明标题层级，突出双链、标签与行内代码，适合结构化知识沉淀。',
    },
    editorialSerif: {
      name: '人文书卷',
      description: '以屏显中文衬线体与宽行距呈现书籍级长文阅读质感，适合深度文章与读书笔记。',
    },
    customDefaultName: '自定义文档主题',
    customDefaultDescription: '基于「{{baseName}}」自定义的文档排版主题',
  },
  paths: {
    untitledFallback: '未命名',
    errors: {
      nullByte: '非法空字节路径: {{input}}',
      absoluteDrive: '非法绝对盘符路径: {{input}}',
      parentSegment: '非法路径段 "..": {{input}}',
    },
  },
  templates: {
    board: {
      welcomeText: '双击添加便签、几何图形与自动跟随连线。',
    },
    mindmap: {
      branch1: '核心目标',
      branch2: '关键拆解',
    },
    database: {
      colTitle: '文本',
      colStatus: '单选',
      optTodo: '待开始',
      optDoing: '进行中',
      optDone: '已完成',
      colDate: '日期',
      viewTable: '表格',
      viewBoard: '状态看板',
    },
  },
  sort: {
    label: {
      manual: '手动排序',
      nameAsc: '名称 (A → Z)',
      nameDesc: '名称 (Z → A)',
      updatedAsc: '最早修改',
      updatedDesc: '最近修改',
      createdAsc: '最早创建',
      createdDesc: '最新创建',
      kindAsc: '类型',
      kindDesc: '类型（逆序）',
    },
    shortLabel: {
      manual: '手动',
      nameAsc: '名称 A→Z',
      nameDesc: '名称 Z→A',
      updatedAsc: '最早修改',
      updatedDesc: '最近修改',
      createdAsc: '最早创建',
      createdDesc: '最新创建',
      kindAsc: '按类型',
      kindDesc: '类型逆序',
    },
  },
  dataApi: {
    errors: {
      disabled: '工作空间 AI / 外部数据访问开关尚未开启',
      cloudNotAllowed: '尚未授权将本地笔记内容发送至外部云端 AI 服务',
      invalidPath: '非法路径格式 ({{path}})',
      pathDenied: '路径位于禁止访问范围 ({{prefix}})',
      notInAllowlist: '路径不在已授权的访问白名单内',
      policyDeniedFallback: '路径访问被策略拒绝',
      accessDenied: '数据访问被安全网关拒绝: {{reason}}',
      unknownContentKind: '无法识别文档内容类型: {{path}}',
    },
    semantic: {
      sectionPrefix: '[分区] {{title}}',
      docRefPrefix: '[文档引用] {{title}}',
      notePrefix: '备注: {{note}}',
    },
  },
  migration: {
    errors: {
      invalidSchemaVersion: '格式 "{{format}}" 含有无效的 schemaVersion: {{version}}',
      missingStep: '缺少格式 "{{format}}" 从 v{{version}} 升级的迁移器',
      invalidTargetVersion:
        '格式 "{{format}}" 迁移器 v{{fromVersion}} -> v{{toVersion}} 返回了非法版本号 v{{actualVersion}}',
    },
  },
  sync: {
    errors: {
      syncInProgress: '已有正在进行的同步任务，请等待当前同步完成后重试',
      nonCanonicalPath: '远端或本地包含非规范路径: {{path}}',
      unsafePathRejected: '拒绝同步不安全路径: {{error}}',
      remoteMissing404: '远端清单声明该文件存在，但实际下载返回 404，已中止该条目以防误删',
      manifestMissingSchemaVersion: '远端同步清单格式损坏：缺少有效的 schemaVersion',
      manifestUnsupportedVersion:
        '远端同步清单版本 (v{{version}}) 高于当前客户端支持版本 (v1)，已拒绝覆写以保护数据',
      manifestMissingEntries: '远端同步清单格式损坏：缺少 entries 索引表',
      webdavMkcolFailed: '创建 WebDAV 目录失败 ({{label}}): HTTP {{status}}',
      webdavUnexpectedResponse: 'WebDAV 响应异常: HTTP {{status}} {{statusText}}',
      webdavNetworkError: 'WebDAV 网络请求失败: {{error}}',
      webdavFetchManifestFailed: '拉取 WebDAV 同步清单失败: HTTP {{status}}',
      webdavWriteManifestFailed: '写入 WebDAV 同步清单失败: HTTP {{status}}',
      webdavDownloadFailed: '下载 WebDAV 文件失败 ({{path}}): HTTP {{status}}',
      webdavUploadFailed: '上传 WebDAV 文件失败 ({{path}}): HTTP {{status}}',
      webdavDeleteFailed: '删除 WebDAV 文件失败 ({{path}}): HTTP {{status}}',
      s3AuthOrBucketFailed: 'S3 鉴权或桶访问失败: HTTP {{status}}',
      s3ConnectionError: 'S3 连接异常: {{error}}',
      s3FetchManifestFailed: '拉取 S3 同步清单失败: HTTP {{status}}',
      s3WriteManifestFailed: '写入 S3 同步清单失败: HTTP {{status}}',
      s3DownloadFailed: '下载 S3 文件失败 ({{path}}): HTTP {{status}}',
      s3UploadFailed: '上传 S3 文件失败 ({{path}}): HTTP {{status}}',
      s3DeleteFailed: '删除 S3 文件失败 ({{path}}): HTTP {{status}}',
    },
    messages: {
      webdavConnected: 'WebDAV 连接成功 (HTTP {{status}})',
      s3Connected: 'S3 对象存储连通正常 (HTTP {{status}})',
    },
  },
} as const;
