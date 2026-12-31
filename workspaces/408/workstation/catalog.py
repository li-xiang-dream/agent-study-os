# -*- coding: utf-8 -*-
"""Textbook page index, section bookmarks, exam frequency metadata,
paired-concept reference table, and local debt-list loader for 408 Workstation.
"""
import glob
import json
import os
import re
import sys

WS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("STUDY_408_ROOT") or os.path.dirname(WS_DIR)
TOOLS_DIR = os.path.join(ROOT, "_tools")
if TOOLS_DIR not in sys.path:
    sys.path.insert(0, TOOLS_DIR)

from build_review_hub import collect_data  # reuses mindmap/thumb/xmind/slides collection

TEXTBOOK_ROOT = os.environ.get("STUDY_TEXTBOOK_ROOT") or os.path.join(os.path.dirname(ROOT), "教材")
_DEFAULT_PAGE_TEXT = os.path.join(TEXTBOOK_ROOT, "工具", "页文本")
_REPO_PAGE_TEXT = os.path.normpath(os.path.join(ROOT, "..", "..", "tools", "textbook-ocr", "页文本"))
PAGE_TEXT_ROOT = (
    os.environ.get("STUDY_PAGE_TEXT_ROOT")
    or (_DEFAULT_PAGE_TEXT if os.path.isdir(_DEFAULT_PAGE_TEXT) else _REPO_PAGE_TEXT)
)
SUPP_DIR = os.path.join(TEXTBOOK_ROOT, "408", "补充页")

BOOKS = {
    "wd_os": {
        "id": "wd_os",
        "name": "王道 2027《操作系统》",
        "short": "王道 OS",
        "sub": "os",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408", "2027年操作系统考研复习指导.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "2027年操作系统考研复习指导"),
        "default_offset": 14,
    },
    "wd_co": {
        "id": "wd_co",
        "name": "王道 2027《计算机组成原理》",
        "short": "王道 计组",
        "sub": "co",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408", "2027年计算机组成原理考研复习指导.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "2027年计算机组成原理考研复习指导"),
        "default_offset": 14,
    },
    "wd_ds": {
        "id": "wd_ds",
        "name": "王道 2027《数据结构》",
        "short": "王道 数据结构",
        "sub": "ds",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408", "王道2027年数据结构考研复习指导.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "王道2027年数据结构考研复习指导"),
        "default_offset": 14,
    },
    "wd_cn": {
        "id": "wd_cn",
        "name": "王道 2027《计算机网络》",
        "short": "王道 计网",
        "sub": "cn",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408", "2027年计算机网络考研复习指导.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "2027年计算机网络考研复习指导"),
        "default_offset": 3,
    },
    "classic_os": {
        "id": "classic_os",
        "name": "汤小丹《操作系统》第4版",
        "short": "汤小丹 OS",
        "sub": "os",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408经典", "操作系统-第4版-汤小丹-西电.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "操作系统-第4版-汤小丹-西电"),
        "default_offset": 8,
    },
    "classic_co": {
        "id": "classic_co",
        "name": "袁春风《计算机组成与系统结构》第3版",
        "short": "袁春风 计组",
        "sub": "co",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408经典", "计算机组成与系统结构-第3版-袁春风.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "计算机组成与系统结构-第3版-袁春风"),
        "default_offset": 17,
    },
    "classic_ds": {
        "id": "classic_ds",
        "name": "严蔚敏《数据结构（C语言版）》",
        "short": "严蔚敏 数据结构",
        "sub": "ds",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408经典", "数据结构-C语言版-严蔚敏-清华.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "数据结构-C语言版-严蔚敏-清华"),
        "default_offset": 10,
    },
    "classic_cn": {
        "id": "classic_cn",
        "name": "谢希仁《计算机网络》第8版",
        "short": "谢希仁 计网",
        "sub": "cn",
        "pdf": os.path.join(TEXTBOOK_ROOT, "408经典", "计算机网络-第8版-谢希仁-电子工业.pdf"),
        "text_dir": os.path.join(PAGE_TEXT_ROOT, "计算机网络-第8版-谢希仁-电子工业"),
        "default_offset": 11,
    },
}

# Exact Wangdao 2027 printed pages + Classic textbook printed pages + Exam frequency tags
CHAPTER_BOOKMARKS = {
    "os-1": {
        "freq": "★★★ 高频选择（2–4分/年）",
        "wdBook": "wd_os",
        "classicBook": "classic_os",
        "sections": [
            {"code": "1.1", "title": "概念、功能、四大特征", "wd": 1, "cl": 1, "tag": "高频选择"},
            {"code": "1.2", "title": "发展与分类（批处理/分时/实时）", "wd": 8, "cl": 5, "tag": "常规选择"},
            {"code": "1.3", "title": "运行环境：双重模式/中断异常/系统调用", "wd": 15, "cl": 293, "tag": "必考核心"},
            {"code": "1.4", "title": "体系结构（大内核/微内核/外核）", "wd": 26, "cl": 22, "tag": "常规选择"},
            {"code": "1.5", "title": "操作系统引导（BIOS→MBR→PBR→内核）", "wd": 29, "cl": 22, "tag": "近年新增"},
            {"code": "1.6", "title": "虚拟机（第一类/第二类 VMM）", "wd": 30, "cl": 28, "tag": "2025新考"},
        ],
    },
    "os-2": {
        "freq": "★★★★★ 绝对大头（12–18分，含PV大题）",
        "wdBook": "wd_os",
        "classicBook": "classic_os",
        "sections": [
            {"code": "2.1", "title": "进程概念/状态/控制/通信/线程", "wd": 38, "cl": 35, "tag": "必考选择"},
            {"code": "2.2", "title": "CPU调度层次、指标与经典算法", "wd": 66, "cl": 85, "tag": "必考计算"},
            {"code": "2.3", "title": "同步互斥、信号量PV、管程、经典同步", "wd": 99, "cl": 47, "tag": "必考大题"},
            {"code": "2.4", "title": "死锁概念、预防、银行家避免、检测解除", "wd": 149, "cl": 104, "tag": "高频大题"},
        ],
    },
    "os-3": {
        "freq": "★★★★★ 核心大头（10–15分，常结合计组）",
        "wdBook": "wd_os",
        "classicBook": "classic_os",
        "sections": [
            {"code": "3.1", "title": "连续分配、基本分页/快表/多级页表/分段", "wd": 176, "cl": 120, "tag": "必考计算"},
            {"code": "3.2", "title": "虚拟内存、请求分页、页面置换、抖动/工作集", "wd": 212, "cl": 153, "tag": "必考大题"},
        ],
    },
    "os-4": {
        "freq": "★★★★ 高频（6–10分，常出大题）",
        "wdBook": "wd_os",
        "classicBook": "classic_os",
        "sections": [
            {"code": "4.1", "title": "文件基础与逻辑结构", "wd": 251, "cl": 221, "tag": "常规选择"},
            {"code": "4.2", "title": "目录/FCB/索引节点/物理结构/共享保护", "wd": 257, "cl": 232, "tag": "必考大题"},
            {"code": "4.3", "title": "文件系统布局、空闲空间管理、VFS", "wd": 294, "cl": 259, "tag": "高频选择"},
        ],
    },
    "os-5": {
        "freq": "★★★ 中高频（4–6分）",
        "wdBook": "wd_os",
        "classicBook": "classic_os",
        "sections": [
            {"code": "5.1", "title": "I/O设备、控制方式与软件层次", "wd": 305, "cl": 178, "tag": "高频选择"},
            {"code": "5.2", "title": "SPOOLing、设备分配、缓冲区管理", "wd": 318, "cl": 198, "tag": "常规选择"},
            {"code": "5.3", "title": "磁盘结构、调度算法与固态硬盘SSD", "wd": 340, "cl": 214, "tag": "高频计算"},
        ],
    },
    "co-1": {
        "freq": "★★★ 基础必拿（2–4分/年）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "1.1", "title": "计算机发展历程（408大纲已删）", "wd": 1, "cl": 1, "tag": "大纲已删"},
            {"code": "1.2", "title": "硬件组成、层次结构、ISA与翻译链", "wd": 3, "cl": 3, "tag": "高频选择"},
            {"code": "1.3", "title": "性能指标（字长/容量/CPI/主频/MIPS）", "wd": 12, "cl": 16, "tag": "必考计算"},
        ],
    },
    "co-2": {
        "freq": "★★★★★ 必考核心（8–12分，选择+大题）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "2.1", "title": "数制转换、原反补移码、C语言类型转换", "wd": 20, "cl": 23, "tag": "必考核心"},
            {"code": "2.2", "title": "加法器、补码加减、OF/CF/SF/ZF、乘除法器", "wd": 32, "cl": 52, "tag": "高频+挂账"},
            {"code": "2.3", "title": "IEEE 754 浮点数表示、加减运算、大小端对齐", "wd": 53, "cl": 34, "tag": "必考大题"},
        ],
    },
    "co-3": {
        "freq": "★★★★★ 必考大头（10–14分，常与OS虚存联考）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "3.1", "title": "存储器分类、层次与性能指标", "wd": 77, "cl": 206, "tag": "基础选择"},
            {"code": "3.2", "title": "SRAM/DRAM刷新、ROM、低位交叉多模块", "wd": 82, "cl": 210, "tag": "高频计算"},
            {"code": "3.3", "title": "主存与CPU连接、字/位容量扩展", "wd": 97, "cl": 222, "tag": "常规计算"},
            {"code": "3.4", "title": "磁盘存储器与固态硬盘SSD", "wd": 102, "cl": 265, "tag": "常规选择"},
            {"code": "3.5", "title": "Cache映射、地址划分、替换算法、写策略", "wd": 109, "cl": 232, "tag": "必考大题"},
            {"code": "3.6", "title": "页式虚拟存储器与Cache比较", "wd": 130, "cl": 250, "tag": "跨科联考"},
        ],
    },
    "co-4": {
        "freq": "★★★★ 高频（6–10分，x86汇编常出综合题）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "4.1", "title": "指令格式、定长与扩展操作码", "wd": 148, "cl": 91, "tag": "高频计算"},
            {"code": "4.2", "title": "指令寻址与数据寻址方式", "wd": 156, "cl": 96, "tag": "必考选择"},
            {"code": "4.3", "title": "程序的机器级表示（x86汇编/栈帧调用）", "wd": 171, "cl": 102, "tag": "必考大题"},
            {"code": "4.4", "title": "CISC 与 RISC 对比", "wd": 190, "cl": 122, "tag": "常规选择"},
        ],
    },
    "co-5": {
        "freq": "★★★★★ 压轴核心（10–15分，流水线/数据通路）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "5.1-5.2", "title": "CPU功能、寄存器与指令执行周期", "wd": 195, "cl": 129, "tag": "基础选择"},
            {"code": "5.3", "title": "单总线与专用数据通路", "wd": 206, "cl": 133, "tag": "必考大题"},
            {"code": "5.4", "title": "硬布线控制器与微程序控制器", "wd": 228, "cl": 150, "tag": "高频选择"},
            {"code": "5.5", "title": "异常和中断机制", "wd": 242, "cl": 158, "tag": "跨科联考"},
            {"code": "5.6-5.7", "title": "五段流水线、冒险与多处理器", "wd": 247, "cl": 165, "tag": "必考大题"},
        ],
    },
    "co-6": {
        "freq": "★★ 低频（2分左右）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "6.1", "title": "总线分类与带宽计算", "wd": 273, "cl": 273, "tag": "高频公式"},
            {"code": "6.2", "title": "总线仲裁（已删）与总线定时", "wd": 280, "cl": 278, "tag": "了解即可"},
        ],
    },
    "co-7": {
        "freq": "★★★ 中高频（4–6分，中断/DMA常考）",
        "wdBook": "wd_co",
        "classicBook": "classic_co",
        "sections": [
            {"code": "7.1-7.2", "title": "I/O接口与编址方式", "wd": 292, "cl": 282, "tag": "常规选择"},
            {"code": "7.3", "title": "程序查询、程序中断、多重中断与DMA", "wd": 302, "cl": 292, "tag": "必考对比"},
        ],
    },
}

# Pragmatic paired-concept table (targets "成对概念混淆")
PAIRED_CONCEPTS = [
    {"sub": "OS", "ch": "os-1", "a": "并发 (Concurrency)", "b": "并行 (Parallelism)",
     "diff": "并发：同一时间间隔内多个事件交替推进（单核也能并发）；并行：同一时刻真正同时执行（必须多核/多硬件）。",
     "trap": "单 CPU 多道程序是「并发」而非并行；CPU 与 I/O 设备之间可以「并行」。"},
    {"sub": "OS", "ch": "os-1", "a": "外中断（中断）", "b": "内中断（异常/例外）",
     "diff": "外中断来自 CPU 外部、异步（时钟、I/O），可屏蔽/不可屏蔽；内中断来自当前指令、同步（陷阱 Trap、故障 Fault、终止 Abort），不可屏蔽。",
     "trap": "系统调用（访管指令）属于「内中断中的陷阱（Trap）」，不是外中断！"},
    {"sub": "OS", "ch": "os-1", "a": "用户态 → 核心态", "b": "核心态 → 用户态",
     "diff": "用户态→核心态：只能通过中断/异常（硬件自动完成）；核心态→用户态：通过执行特权指令修改 PSW 完成。",
     "trap": "用户程序不能直接执行特权指令切回核心态，必须靠陷入（Trap）指令触发异常。"},
    {"sub": "OS", "ch": "os-1", "a": "大内核（宏内核）", "b": "微内核",
     "diff": "大内核把主要服务全放内核态，性能高但耦合重；微内核只留中断/原语/IPC 在内核，可靠易扩展但频繁态切换开销大。",
     "trap": "微内核的缺点不是安全性差，而是「频繁在用户态与核心态之间切换导致性能开销大」。"},
    {"sub": "OS", "ch": "os-1", "a": "库函数", "b": "系统调用",
     "diff": "库函数运行在用户态，部分封装了系统调用（printf/fopen），纯计算库函数（abs/strlen）不触发系统调用；系统调用必陷入核心态。",
     "trap": "并不是所有库函数都会引发态切换。"},
    {"sub": "OS", "ch": "os-2", "a": "进程 (Process)", "b": "线程 (Thread)",
     "diff": "进程是「资源分配」的基本单位（有独立地址空间）；线程是「独立调度」的基本单位（共享所属进程地址空间与文件，仅私有栈/寄存器/PC/TCB）。",
     "trap": "同进程内线程切换不需要切换页表/地址空间，因此开销远小于进程切换。"},
    {"sub": "OS", "ch": "os-2", "a": "用户级线程 (ULT)", "b": "内核级线程 (KLT)",
     "diff": "ULT 由用户线程库管理，切换无需切核心态，但一个线程阻塞全进程阻塞且不能利用多核；KLT 由 OS 调度，能真正多核并行，切换需切核心态。",
     "trap": "多对一模型 = 纯 ULT 缺陷；一对一模型 = KLT 特性。"},
    {"sub": "OS", "ch": "os-2", "a": "死锁 (Deadlock)", "b": "饥饿 (Starvation)",
     "diff": "死锁至少涉及 2 个以上进程且都在阻塞态互相等待，无外力永不解除；饥饿可能仅 1 个进程长期得不到调度/资源（可在就绪态），随环境变化可能解除。",
     "trap": "SJF、优先级调度会产生「饥饿」，不会直接产生死锁；银行家算法处在不安全状态未必立即死锁。"},
    {"sub": "计组", "ch": "co-1", "a": "计算机层次图（剖面）", "b": "程序编译链（时间轴）",
     "diff": "层次图是 5 层同时存在（M4高级→M3汇编→M2操作系统→M1传统机器→M0微程序）；编译链是源程序→汇编→目标文件→可执行文件，不包含 OS。",
     "trap": "你的 1.2 历史错因：编译器是“桥”不占层，操作系统是“地”占 M2 层（在汇编之下）。"},
    {"sub": "计组", "ch": "co-1", "a": "ISA（指令集体系结构）", "b": "微架构（Microarchitecture）",
     "diff": "ISA 是软硬件交界面（指令格式/寻址/寄存器等程序员可见状态）；微架构是底层电路实现（流水线级数、Cache 大小）。",
     "trap": "同一 ISA 可有不同微架构实现（Intel 与 AMD 同跑 x86，二进制兼容）。"},
    {"sub": "计组", "ch": "co-1", "a": "机器字长 / 指令字长", "b": "存储字长",
     "diff": "机器字长=ALU/通用寄存器宽度；指令字长=单条指令位数；存储字长=单个存储单元（一个地址）位数（按字节编址为 8 位）。",
     "trap": "三者互不相等！算主存容量必须用「2^地址线 × 存储字长」，不能乱乘机器字长。"},
    {"sub": "计组", "ch": "co-2", "a": "OF（溢出标志）", "b": "CF（进位/借位标志）",
     "diff": "OF = Cₙ ⊕ Cₙ₋₁，仅对「有符号数」加减有意义；CF = Sub ⊕ C_out，仅对「无符号数」加减有意义。",
     "trap": "同一套加法器电路同时生成 OF 和 CF，硬件不区分有/无符号，全靠指令决定看哪个标志位。"},
    {"sub": "计组", "ch": "co-2", "a": "逻辑移位", "b": "算术移位",
     "diff": "逻辑移位面向无符号数，左右移均补 0；算术移位符号位不动，负数补码左移补 0、右移补 1。",
     "trap": "补码算术右移 1 位是向下取整（如 -5 >> 1 = -3），而 C 语言整数除 2 是向 0 取整（-5 / 2 = -2）。"},
    {"sub": "计组", "ch": "co-2", "a": "大端模式 (Big-Endian)", "b": "小端模式 (Little-Endian)",
     "diff": "大端：最高有效字节 MSB 存低地址；小端：最低有效字节 LSB 存低地址（x86 采用）。",
     "trap": "大小端只影响「多字节数据内部字节顺序」，数组元素本身始终按地址递增排列。"},
    {"sub": "计组", "ch": "co-3", "a": "SRAM（静态 RAM）", "b": "DRAM（动态 RAM）",
     "diff": "SRAM 靠双稳态触发器，速度快、不刷新、非破坏性读出、集成度低 → Cache；DRAM 靠电容电荷，集成度高、需定时刷新、破坏性读出、行列地址复用 → 主存。",
     "trap": "DRAM 行列地址复用使地址引脚减半，但需要行选通 RAS / 列选通 CAS 两次送地址。"},
    {"sub": "计组", "ch": "co-3", "a": "全写法（写直达）", "b": "写回法（Write-Back）",
     "diff": "写命中时：全写法同时写 Cache 和主存（常配写缓冲 + 非写分配）；写回法只写 Cache 并置脏位=1，替换时再写回主存（常配写分配）。",
     "trap": "写回法必须在 Cache 行控制位中额外增加 1 位「脏位（修改位）」，算 Cache 总容量时绝不能漏！"},
    {"sub": "计组", "ch": "co-3", "a": "Cache（硬件透明）", "b": "虚拟存储器（软硬结合）",
     "diff": "Cache 解决 CPU-主存速度差，全硬件管理对程序员透明，缺失开销小；虚存解决主存容量不足，OS+MMU 管理，缺页开销极大（进核心态切进程）。",
     "trap": "Cache 命中失败由硬件直接访主存不切进程；缺页异常由 OS 软件处理且阻塞当前进程。"},
]


class BookIndex:
    """Loads _index.jsonl for each textbook and maps printed <-> physical pages."""

    def __init__(self):
        self._cache = {}

    def _load(self, book_id):
        if book_id in self._cache:
            return self._cache[book_id]
        cfg = BOOKS[book_id]
        printed_to_phys = {}
        phys_to_printed = {}
        idx_file = os.path.join(cfg["text_dir"], "_index.jsonl")
        if os.path.isfile(idx_file):
            with open(idx_file, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue
                    row = json.loads(line)
                    pg = row.get("page")
                    pr = row.get("printed")
                    if isinstance(pg, int):
                        phys_to_printed[pg] = pr
                        if isinstance(pr, int) and pr not in printed_to_phys:
                            printed_to_phys[pr] = pg
        data = {
            "printed_to_phys": printed_to_phys,
            "phys_to_printed": phys_to_printed,
            "default_offset": cfg["default_offset"],
        }
        self._cache[book_id] = data
        return data

    def to_physical(self, book_id, printed):
        info = self._load(book_id)
        if printed in info["printed_to_phys"]:
            return info["printed_to_phys"][printed]
        # Fallback interpolation using nearest lower known printed page
        keys = [k for k in info["printed_to_phys"] if k <= printed]
        if keys:
            k = max(keys)
            return info["printed_to_phys"][k] + (printed - k)
        return printed + info["default_offset"]

    def to_printed(self, book_id, physical):
        info = self._load(book_id)
        pr = info["phys_to_printed"].get(physical)
        if isinstance(pr, int):
            return pr
        return max(1, physical - info["default_offset"])

    def search(self, book_id, query, limit=30):
        cfg = BOOKS.get(book_id)
        if not cfg:
            return []
        q = query.strip()
        if not q:
            return []
        q_low = q.lower()
        tdir = cfg["text_dir"]
        if not os.path.isdir(tdir):
            return []
        hits = []
        for fn in sorted(os.listdir(tdir)):
            if not re.match(r"^P\d+\.txt$", fn):
                continue
            phys = int(fn[1:-4])
            fp = os.path.join(tdir, fn)
            try:
                txt = open(fp, encoding="utf-8", errors="ignore").read()
            except Exception:
                continue
            pos = txt.lower().find(q_low)
            if pos >= 0:
                start = max(0, pos - 40)
                end = min(len(txt), pos + 110)
                snippet = re.sub(r"\s+", " ", txt[start:end]).strip()
                pr = self.to_printed(book_id, phys)
                hits.append({
                    "book": book_id,
                    "physical": phys,
                    "printed": pr,
                    "snippet": snippet,
                })
                if len(hits) >= limit:
                    break
        return hits


def load_debt_files():
    """Read local 欠账清单 Markdown files across all subjects."""
    debts = []
    pattern = os.path.join(ROOT, "*", "复习", "*欠账清单*.md")
    for fp in sorted(glob.glob(pattern)):
        rel = os.path.relpath(fp, ROOT).replace("\\", "/")
        try:
            content = open(fp, encoding="utf-8").read()
        except Exception:
            continue
        debts.append({
            "path": rel,
            "name": os.path.basename(fp),
            "subject": rel.split("/")[0],
            "content": content,
        })
    return debts


def build_bootstrap_payload():
    subjects = collect_data()
    for s in subjects:
        for ch in s["chapters"]:
            bm = CHAPTER_BOOKMARKS.get(ch["id"])
            if bm:
                ch["freq"] = bm["freq"]
                ch["wdBook"] = bm["wdBook"]
                ch["classicBook"] = bm["classicBook"]
                ch["sections"] = bm["sections"]
            else:
                ch["freq"] = ""
                ch["wdBook"] = "wd_" + s["id"]
                ch["classicBook"] = "classic_" + s["id"]
                ch["sections"] = []
    return {
        "subjects": subjects,
        "books": {k: {"id": v["id"], "name": v["name"], "short": v["short"], "sub": v["sub"], "exists": os.path.isfile(v["pdf"])}
                  for k, v in BOOKS.items() if os.path.isfile(v["pdf"])},
        "pairedConcepts": PAIRED_CONCEPTS,
        "debts": load_debt_files(),
    }
