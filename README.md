# 数字机房

把机房、机柜、设备、供电和制冷信息组织到同一个可交互的空间视图中，帮助快速了解机柜位置、设备 U 位以及容量使用情况。

**Python 标准库 · SQLite · Three.js · IndexedDB**

![机房俯瞰、容量概览与机柜 U 位图](docs/screenshots/overview.png)

> 截图和 [示例项目](examples/demo-project.json) 均为虚构数据。项目侧重机房资产可视化与规划，不接入实时传感器。

## 功能

- **空间可视化**：3D 俯瞰和机柜正视锚点；按设备规划功率为机柜着色，查看机柜、空调及配电设施的位置。支持布局编辑、多选移动、10 mm 吸附和微模块组合。
- **机柜与设备管理**：U 位图展示设备名称、类型、功率和可选字段；支持设备上架、编辑、多选、批量上架、复制、迁移和 U 位调整，阻止空间及 U 位冲突。
- **供电与制冷**：汇总设备数量、可用 U 位、规划功率与制冷量；记录 PDU、设备接线、供电节点、断路器和空调参数。未知值及估算口径会在界面说明。
- **资产复用与查找**：按类型管理可复用设备模型，支持自定义设备类型和颜色；按名称、型号、IP 或资产标签搜索定位。
- **项目与协作**：浏览器本地项目、局域网共享项目、编辑 / 只读权限、项目回收站、JSON 导入导出、云端历史版本及断线草稿。

![机柜正视锚点：同时查看一列机柜的上架情况](docs/screenshots/anchor.png)

## 快速开始

需要 **Python 3.11+** 和支持 WebGL 2 的现代浏览器；运行应用不需要安装 Python 第三方依赖。

Windows 可双击 `start-demo.bat`，也可以在项目目录运行：

```powershell
python server.py
```

打开 [http://127.0.0.1:8018/](http://127.0.0.1:8018/)。首次创建数据库时的默认账号是 `admin / admin`；保持启动窗口打开，按 `Ctrl+C` 可停止服务。登录后可在右上角修改密码。

首次启动且默认数据库不存在时，程序自动创建一个**完全虚构**的共享示例：1 个机房、8 个机柜、48 台设备、2 台空调和 1 个配电柜。源码仓库不包含数据库；示例数据来自 [examples/demo-project.json](examples/demo-project.json)。程序使用独立的 8018 端口，不会读取其他端口下的浏览器本地项目。

1. 登录后选择“[云端] 虚构机房示例”，点击场景中的机柜查看 U 位图和供电信息。
2. 切换“锚点 · 机柜正视”，可同时查看一列机柜；点击“展开场景”获得更大视图。
3. 要修改共享示例，点击“开始编辑项目”；编辑完成后点击“结束项目编辑”。“云端”在此指运行本服务的电脑，不依赖第三方云平台。
4. 也可通过“项目操作 → 导入 JSON”选择该示例文件，创建独立的浏览器本地副本，再点击“保存修改”；或新建自己的项目。

首次创建数据库后再次启动不会重新覆盖、重置或复制已有项目。如果明确设置 `DCIM_DB` 指定自定义数据库，则默认不自动放入示例；仅在创建全新自定义数据库时设置 `DCIM_DEMO_SEED=1` 可启用。参考系统格式的另一份虚构样本见 [reference-micro-module.json](examples/reference-micro-module.json)。

项目、机房、机柜、设施和设备的删除入口位于各自的编辑界面，并会提示影响范围。项目进入回收站后可恢复。

## 实现方式

```mermaid
flowchart LR
    UI["浏览器：资产工作台 / Three.js 3D"] --> API["Python HTTP / JSON API"]
    UI --> Local["IndexedDB：本地项目与断线草稿"]
    API --> DB["SQLite：共享项目、账号与历史版本"]
    DB --> Backup["SQLite 在线备份"]
```

- **前端**：原生 JavaScript、CSS、Three.js r170 与 WebGL 2；浏览器无法启用 WebGL 时提供可选择的平面布局。
- **服务端**：Python `http.server` 和 `sqlite3`；提供数据校验、账号权限、项目版本和 JSON 接口。
- **协作控制**：云端项目同一时间只允许一个浏览器窗口持有编辑锁，其他用户可查看当前编辑人；版本检查与锁代次用于阻止过期写入。数据通过轮询更新，并非多人同时编辑。
- **恢复机制**：本地修改支持撤销与回退；云端界面可查看最近 100 条历史版本，断线未同步内容可保存为浏览器草稿。数据库升级前及运行期间定期使用 SQLite 在线备份。

## 数据与部署

| 数据 | 存储位置 | 使用方式 |
| --- | --- | --- |
| 本地项目 | 当前浏览器的 IndexedDB | 手动保存；清理站点数据或更换浏览器、访问地址、端口及协议后可能无法看到原项目 |
| 云端项目、账号及历史版本 | 运行服务的 SQLite 数据库 | 上传本地项目的副本后，可由其他已登录用户查看；编辑者需先取得项目编辑权 |
| 数据库备份 | 默认位于数据库旁的 `backups/` | 升级前和运行中定期创建；需要另外检查、保管备份 |

默认数据库为 `data.sqlite3`，首次启动时由程序创建，仓库不携带数据库；可通过 `DCIM_DB` 指定；`DCIM_BACKUP_DIR` 可指定备份目录，`DCIM_BACKUP_INTERVAL` 设置定期备份间隔（秒）。本地项目建议定期从“项目操作”导出 JSON 备份。

服务默认仅监听本机。可信局域网共享时，先修改默认管理员密码并创建协作账号，再配置与访问域名或 IP 匹配的受信任 HTTPS 证书，例如：

```powershell
$env:DCIM_HOST = '0.0.0.0'
$env:DCIM_PORT = '8018'
$env:DCIM_TLS_CERT = 'C:\path\server-cert.pem'
$env:DCIM_TLS_KEY = 'C:\path\server-key.pem'
python server.py
```

服务电脑需要保持运行，并放通相应端口。此项目是轻量级可信局域网应用，不建议直接暴露到公网。参考系统迁移方法和兼容情况详见 [补充说明](reference-compatibility.md)。

## 指标口径与边界

- U 位余量扣除设备占位及相邻预留空位；自动推荐位置和批量上架默认预留 1 U。
- 机柜供电按双路冗余中的较小单路估算，不直接相加；缺少某路 PDU 数据时默认按单相 220 V、20 A 估算。设备功率因数缺失时采用界面标明的估算。
- 制冷需求基于设备规划功率和其他热负荷；设备功率、空调容量或运行状态缺失时，概览使用界面说明的占位估算，原始记录不被修改。
- 颜色反映规划功率，不表示实时温度或告警；功率 / 制冷数值用于规划展示，不能替代现场计量、完整配电校核或气流仿真。
- 3D 设备采用通用示意模型。参考系统迁移为一次性快照，不会持续同步或修改源系统；能力差异见 [兼容情况](reference-compatibility.md)。

详细的默认值、公式与未校核条件见 [容量与功率计算口径](docs/capacity-calculations.md)。

系统原理、技术架构、SQLite 表及项目数据字段见 [说明文档](说明文档/README.md)。

## 测试

```bash
python -m unittest discover -s tests -v
node --test tests/*.test.cjs
```

浏览器验收脚本使用 Node.js 22+、Windows 版 Microsoft Edge 和临时数据库 / 浏览器配置，例如：

```powershell
node browser-showcase.cjs   # 首次启动自动生成示例及编辑保存
node browser-demo.cjs       # 虚构示例导入与三维视图
node browser-delete.cjs     # 编辑界面中的删除、权限和回收站
node browser-cloud.cjs      # 双浏览器锁、同步和草稿
node browser-advanced.cjs   # 场景与设备批量操作
node browser-migration.cjs  # 虚构参考数据迁移及历史项目恢复
```

## 仓库结构

```text
server.py                 HTTP API、数据校验、账号、示例初始化及数据库
cloud.py                  共享项目锁与版本控制
micro_module.py           微模块导入
migrate_reference.py      参考系统快照迁移
static/                   页面、3D 场景、设备库与本地存储
examples/demo-project.json 虚构演示项目
说明文档/                  原理、架构、存储和字段说明
tests/                    Python 与 JavaScript 单元测试
browser-*.cjs             隔离浏览器验收
```

Three.js 随仓库离线提供，其许可见 [THREE-LICENSE.txt](static/vendor/THREE-LICENSE.txt)。上传前请检查自行导出的 JSON、数据库备份、日志和证书；默认忽略规则不代替对公开内容的人工检查。
