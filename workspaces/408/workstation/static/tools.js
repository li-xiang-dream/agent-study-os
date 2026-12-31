/* 4 Pragmatic 408 Calculation Verifiers (Zero gimmicks, pure step-by-step verification) */
window.Tools408 = (function () {
  function esc(s) {
    return String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function binPad(val, bits) {
    const mask = (1n << BigInt(bits)) - 1n;
    return (BigInt(val) & mask).toString(2).padStart(bits, '0');
  }
  function hexPad(val, nibbles) {
    const mask = (1n << BigInt(nibbles * 4)) - 1n;
    return '0x' + (BigInt(val) & mask).toString(16).toUpperCase().padStart(nibbles, '0');
  }

  function renderToolsPage(mount) {
    mount.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-co">408 核心验算</span>
          <h1>🔧 计算题分步验算器（对照草稿纸抓错专用）</h1>
        </div>
        <div style="font-size:12.5px;color:var(--text2);margin-top:4px">
          覆盖 408 计组第 2–3 章与操作系统第 2 章最容易手算推错的四类硬核题型，输出每一步中间状态。
        </div>
      </div>

      <div class="tabs" id="toolTabs">
        <button class="tab-btn active" data-t="ieee">① IEEE 754 浮点拆解</button>
        <button class="tab-btn" data-t="alu">② 补码加减·标志位·乘除法步进表</button>
        <button class="tab-btn" data-t="cache">③ Cache 地址划分与替换追踪</button>
        <button class="tab-btn" data-t="os">④ OS 调度甘特图与银行家算法</button>
      </div>
      <div id="toolBody"></div>
    `;

    const body = mount.querySelector('#toolBody');
    const tabs = mount.querySelectorAll('#toolTabs .tab-btn');
    function show(id) {
      tabs.forEach(b => b.classList.toggle('active', b.dataset.t === id));
      if (id === 'ieee') renderIEEE(body);
      else if (id === 'alu') renderALU(body);
      else if (id === 'cache') renderCache(body);
      else renderOS(body);
    }
    tabs.forEach(b => b.onclick = () => show(b.dataset.t));
    show('ieee');
  }

  /* ==================== 1. IEEE 754 ==================== */
  function renderIEEE(el) {
    el.innerHTML = `
      <div class="tool-card">
        <h2>IEEE 754 单精度 (float 32位) / 双精度 (double 64位) 互转与拆解</h2>
        <p class="tool-desc">支持输入十进制小数（如 <code>-10.5</code>、<code>0.15625</code>）或十六进制机器数（如 <code>0xC1280000</code>、<code>0x00400000</code>、<code>0x7F800000</code>）。</p>
        <div class="form-grid">
          <div class="field">
            <label>输入模式</label>
            <select id="ieMode">
              <option value="dec">十进制 → IEEE 754</option>
              <option value="hex32">32位十六进制 → 真值</option>
              <option value="hex64">64位十六进制 → 真值</option>
            </select>
          </div>
          <div class="field" style="flex:1;min-width:200px">
            <label>数值 / 十六进制</label>
            <input id="ieVal" value="-10.5" placeholder="例如 -10.5 或 0xC1280000">
          </div>
          <button class="icon-btn primary" id="ieRun">计算拆解</button>
          <button class="icon-btn" id="ieDemo1">例: -10.5</button>
          <button class="icon-btn" id="ieDemo2">例: 0xC1280000</button>
          <button class="icon-btn" id="ieDemo3">例: 非规格化 0x00400000</button>
        </div>
        <div class="result-box" id="ieOut"></div>
      </div>
    `;

    function decodeFloat32(u32) {
      const s = (u32 >>> 31) & 1;
      const e = (u32 >>> 23) & 0xFF;
      const m = u32 & 0x7FFFFF;
      const eBin = e.toString(2).padStart(8, '0');
      const mBin = m.toString(2).padStart(23, '0');
      const hex = '0x' + (u32 >>> 0).toString(16).toUpperCase().padStart(8, '0');
      const dv = new DataView(new ArrayBuffer(4));
      dv.setUint32(0, u32 >>> 0, false);
      const val = dv.getFloat32(0, false);

      let kind, formula;
      if (e === 0 && m === 0) {
        kind = '机器零（±0）';
        formula = s ? '-0.0' : '+0.0';
      } else if (e === 0 && m !== 0) {
        kind = '非规格化数（无隐藏位 1，指数固定 -126）';
        formula = `${s ? '-' : '+'} 0.${mBin.replace(/0+$/, '') || '0'} × 2^(-126) = ${val}`;
      } else if (e === 255 && m === 0) {
        kind = '无穷大（±∞）';
        formula = s ? '-∞' : '+∞';
      } else if (e === 255 && m !== 0) {
        kind = '非数（NaN）';
        formula = 'NaN';
      } else {
        kind = '规格化数（1 ≤ E ≤ 254，隐藏位 1）';
        const trueE = e - 127;
        const fracTrim = mBin.replace(/0+$/, '') || '0';
        formula = `${s ? '-' : '+'} 1.${fracTrim}₂ × 2^(${e} - 127) = ${s ? '-' : '+'} 1.${fracTrim}₂ × 2^(${trueE}) = ${val}`;
      }
      return { s, e, m, eBin, mBin, hex, val, kind, formula };
    }

    function decodeFloat64(u64Big) {
      const s = Number((u64Big >> 63n) & 1n);
      const e = Number((u64Big >> 52n) & 0x7FFn);
      const m = u64Big & ((1n << 52n) - 1n);
      const eBin = e.toString(2).padStart(11, '0');
      const mBin = m.toString(2).padStart(52, '0');
      const hex = '0x' + u64Big.toString(16).toUpperCase().padStart(16, '0');
      const dv = new DataView(new ArrayBuffer(8));
      dv.setBigUint64(0, u64Big, false);
      const val = dv.getFloat64(0, false);
      let kind = '规格化数（偏置 1023）';
      if (e === 0 && m === 0n) kind = '机器零（±0）';
      else if (e === 0) kind = '非规格化数（指数固定 -1022）';
      else if (e === 2047 && m === 0n) kind = '无穷大（±∞）';
      else if (e === 2047) kind = '非数（NaN）';
      return { s, e, eBin, mBin, hex, val, kind };
    }

    function run() {
      const mode = el.querySelector('#ieMode').value;
      const raw = el.querySelector('#ieVal').value.trim();
      const out = el.querySelector('#ieOut');
      try {
        if (mode === 'dec') {
          const num = Number(raw);
          if (Number.isNaN(num) && raw.toLowerCase() !== 'nan') throw new Error('请输入有效十进制数');
          const b32 = new DataView(new ArrayBuffer(4));
          b32.setFloat32(0, num, false);
          const f32 = decodeFloat32(b32.getUint32(0, false));
          const b64 = new DataView(new ArrayBuffer(8));
          b64.setFloat64(0, num, false);
          const f64 = decodeFloat64(b64.getBigUint64(0, false));
          out.innerHTML = `
            <div><b>32 位单精度 float：</b> <code style="font-size:14px">${f32.hex}</code> &nbsp; <span class="tag-chip tag-co">${f32.kind}</span></div>
            <div class="bit-row">
              <span class="bit-box bit-s">S: ${f32.s}</span>
              <span class="bit-box bit-e">E(8位): ${f32.eBin} (${f32.e})</span>
              <span class="bit-box bit-m">M(23位): ${f32.mBin}</span>
            </div>
            <div><b>推导式：</b><code>${esc(f32.formula)}</code></div>
            <hr style="border:0;border-top:1px solid var(--border);margin:10px 0">
            <div><b>64 位双精度 double：</b> <code>${f64.hex}</code> &nbsp; <span class="tag-chip tag-os">${f64.kind}</span></div>
            <div class="bit-row">
              <span class="bit-box bit-s">S: ${f64.s}</span>
              <span class="bit-box bit-e">E(11位): ${f64.eBin} (${f64.e}, e=${f64.e - 1023})</span>
              <span class="bit-box bit-m">M(52位): ${f64.mBin}</span>
            </div>
          `;
        } else if (mode === 'hex32') {
          const clean = raw.replace(/^0x/i, '').replace(/\s+/g, '');
          if (!/^[0-9a-fA-F]{1,8}$/.test(clean)) throw new Error('请输入 1~8 位十六进制数');
          const u32 = parseInt(clean.padStart(8, '0'), 16) >>> 0;
          const f32 = decodeFloat32(u32);
          out.innerHTML = `
            <div><b>十六进制：</b><code>${f32.hex}</code> → <b>真值：<code>${f32.val}</code></b> &nbsp; <span class="tag-chip tag-co">${f32.kind}</span></div>
            <div class="bit-row">
              <span class="bit-box bit-s">S: ${f32.s}</span>
              <span class="bit-box bit-e">E(8位): ${f32.eBin} (十进制 ${f32.e})</span>
              <span class="bit-box bit-m">M(23位): ${f32.mBin}</span>
            </div>
            <div><b>还原步骤：</b><code>${esc(f32.formula)}</code></div>
          `;
        } else {
          const clean = raw.replace(/^0x/i, '').replace(/\s+/g, '');
          if (!/^[0-9a-fA-F]{1,16}$/.test(clean)) throw new Error('请输入 1~16 位十六进制数');
          const u64 = BigInt('0x' + clean.padStart(16, '0'));
          const f64 = decodeFloat64(u64);
          out.innerHTML = `
            <div><b>十六进制：</b><code>${f64.hex}</code> → <b>真值：<code>${f64.val}</code></b> &nbsp; <span class="tag-chip tag-os">${f64.kind}</span></div>
            <div class="bit-row">
              <span class="bit-box bit-s">S: ${f64.s}</span>
              <span class="bit-box bit-e">E(11位): ${f64.eBin} (${f64.e})</span>
              <span class="bit-box bit-m">M(52位): ${f64.mBin}</span>
            </div>
          `;
        }
      } catch (err) {
        out.innerHTML = `<span style="color:var(--err)">${esc(err.message)}</span>`;
      }
    }

    el.querySelector('#ieRun').onclick = run;
    el.querySelector('#ieDemo1').onclick = () => { el.querySelector('#ieMode').value = 'dec'; el.querySelector('#ieVal').value = '-10.5'; run(); };
    el.querySelector('#ieDemo2').onclick = () => { el.querySelector('#ieMode').value = 'hex32'; el.querySelector('#ieVal').value = '0xC1280000'; run(); };
    el.querySelector('#ieDemo3').onclick = () => { el.querySelector('#ieMode').value = 'hex32'; el.querySelector('#ieVal').value = '0x00400000'; run(); };
    run();
  }

  /* ==================== 2. 补码加减标志位 + 乘除法器 ==================== */
  function renderALU(el) {
    el.innerHTML = `
      <div class="tool-card">
        <h2>A. 补码加减运算 & 四标志位（OF / CF / SF / ZF）进位链验算</h2>
        <p class="tool-desc">展示最高数值位进位 <code>C(n-1)</code> 与符号位进位 <code>Cn</code>，验证 <code>OF = Cn ⊕ C(n-1)</code>、<code>CF = Sub ⊕ Cout</code> 及双符号位变形补码。</p>
        <div class="form-grid">
          <div class="field"><label>位宽 n</label>
            <select id="aluBits"><option value="4">4 位</option><option value="8" selected>8 位</option><option value="16">16 位</option></select>
          </div>
          <div class="field"><label>操作数 A（十进制）</label><input id="aluA" type="number" value="-100" style="width:110px"></div>
          <div class="field"><label>运算</label>
            <select id="aluOp"><option value="add">A + B（Sub=0）</option><option value="sub" selected>A - B（Sub=1）</option></select>
          </div>
          <div class="field"><label>操作数 B（十进制）</label><input id="aluB" type="number" value="50" style="width:110px"></div>
          <button class="icon-btn primary" id="aluRun">验算标志位</button>
        </div>
        <div class="result-box" id="aluOut"></div>
      </div>

      <div class="tool-card">
        <h2>B. 乘法器（无符号右移 / Booth 补码一位乘）& 除法器（R:Q 左移）单步表</h2>
        <p class="tool-desc">专治计组第 2 章挂账：输入小整数（如 <code>13 × 9</code>、<code>-5 × 3</code>、<code>7 ÷ 2</code>），逐轮输出寄存器变化表核对手算。</p>
        <div class="form-grid">
          <div class="field"><label>运算器类型</label>
            <select id="mdType">
              <option value="umul">无符号乘法器（P:Y 逻辑右移）</option>
              <option value="booth">Booth 补码一位乘（双位判别+算术右移）</option>
              <option value="udiv">无符号恢复余数除法（R:Q 左移试商）</option>
            </select>
          </div>
          <div class="field"><label>位宽 n</label>
            <select id="mdBits"><option value="4" selected>4 位（手算推荐）</option><option value="8">8 位</option></select>
          </div>
          <div class="field"><label>X（被乘数/被除数）</label><input id="mdX" type="number" value="13" style="width:110px"></div>
          <div class="field"><label>Y（乘数/除数）</label><input id="mdY" type="number" value="9" style="width:110px"></div>
          <button class="icon-btn primary" id="mdRun">生成逐轮步骤表</button>
        </div>
        <div class="result-box" id="mdOut"></div>
      </div>
    `;

    function runAlu() {
      const n = parseInt(el.querySelector('#aluBits').value, 10);
      const A = parseInt(el.querySelector('#aluA').value, 10) || 0;
      const B = parseInt(el.querySelector('#aluB').value, 10) || 0;
      const isSub = el.querySelector('#aluOp').value === 'sub';
      const mask = (1 << n) - 1;
      const uA = ((A % (1 << n)) + (1 << n)) & mask;
      const uB = ((B % (1 << n)) + (1 << n)) & mask;
      const effB = isSub ? ((~uB) & mask) : uB;
      const cin0 = isSub ? 1 : 0;

      // Ripple carry bit-by-bit
      let c = cin0;
      const carries = [c];
      let res = 0;
      for (let i = 0; i < n; i++) {
        const ba = (uA >> i) & 1;
        const bb = (effB >> i) & 1;
        const sum = ba + bb + c;
        res |= ((sum & 1) << i);
        c = sum >> 1;
        carries.push(c);
      }
      const Cn = carries[n];
      const Cnm1 = carries[n - 1];
      const OF = Cn ^ Cnm1;
      const CF = (isSub ? 1 : 0) ^ Cn;
      const SF = (res >> (n - 1)) & 1;
      const ZF = res === 0 ? 1 : 0;
      const signedRes = SF ? res - (1 << n) : res;
      const signedA = ((uA >> (n - 1)) & 1) ? uA - (1 << n) : uA;
      const signedB = ((uB >> (n - 1)) & 1) ? uB - (1 << n) : uB;

      // Dual sign bits
      const dA = (((uA >> (n - 1)) & 1) << n) | uA;
      const dEffB = (((effB >> (n - 1)) & 1) << n) | effB;
      const dSum = (dA + dEffB + cin0) & ((1 << (n + 1)) - 1);
      const ds = ((dSum >> (n - 1)) & 3).toString(2).padStart(2, '0');

      el.querySelector('#aluOut').innerHTML = `
        <div class="mono" style="line-height:1.8">
          <div><b>A 补码：</b>${binPad(uA, n)}（有符号=${signedA}，无符号=${uA}）</div>
          <div><b>B 补码：</b>${binPad(uB, n)}（有符号=${signedB}，无符号=${uB}）${isSub ? ` → 取反加1：<code>${binPad(effB, n)} + 1</code>` : ''}</div>
          <div><b>运算结果：</b>${binPad(res, n)}（Hex: ${hexPad(res, n / 4)}，有符号解释=${signedRes}，无符号解释=${res}）</div>
          <div><b>进位链：</b>最高数值位进位 <code>C${n - 1}=${Cnm1}</code>，符号位进位 <code>C${n}(Cout)=${Cn}</code>，双符号位 = <code>${ds}</code>（${ds === '01' ? '正溢' : ds === '10' ? '负溢' : '无溢出'}）</div>
        </div>
        <div class="bit-row" style="margin-top:8px">
          <span class="bit-box ${OF ? 'bit-s' : 'bit-m'}">OF = C${n}⊕C${n - 1} = ${OF}（${OF ? '有符号溢出!' : '有符号正常'}）</span>
          <span class="bit-box ${CF ? 'bit-s' : 'bit-e'}">CF = Sub⊕Cout = ${CF}（${CF ? (isSub ? '无符号借位!' : '无符号进位!') : '无符号正常'}）</span>
          <span class="bit-box bit-e">SF = ${SF}</span>
          <span class="bit-box bit-e">ZF = ${ZF}</span>
        </div>
      `;
    }

    function runMulDiv() {
      const type = el.querySelector('#mdType').value;
      const n = parseInt(el.querySelector('#mdBits').value, 10);
      const X = parseInt(el.querySelector('#mdX').value, 10) || 0;
      const Y = parseInt(el.querySelector('#mdY').value, 10) || 0;
      const out = el.querySelector('#mdOut');
      const mask = (1 << n) - 1;

      if (type === 'umul') {
        const uX = Math.abs(X) & mask, uY = Math.abs(Y) & mask;
        let C = 0, P = 0, yReg = uY;
        const rows = [`<tr><td>初始</td><td>0</td><td>${binPad(P, n)}</td><td>${binPad(yReg, n)}</td><td>X=${binPad(uX, n)} (${uX}), Y=${binPad(uY, n)} (${uY})</td></tr>`];
        for (let step = 1; step <= n; step++) {
          const lsb = yReg & 1;
          let act = '';
          if (lsb === 1) {
            const sum = P + uX;
            C = (sum >> n) & 1;
            P = sum & mask;
            act = `Y末位=1 → P+X`;
          } else {
            C = 0;
            act = `Y末位=0 → P+0`;
          }
          // Right shift (C, P, yReg)
          const pLsb = P & 1;
          P = ((C << (n - 1)) | (P >> 1)) & mask;
          yReg = ((pLsb << (n - 1)) | (yReg >> 1)) & mask;
          C = 0;
          rows.push(`<tr><td>第 ${step} 轮</td><td>${C}</td><td>${binPad(P, n)}</td><td>${binPad(yReg, n)}</td><td>${act}，再逻辑右移 1 位</td></tr>`);
        }
        const prod = (P << n) | yReg;
        out.innerHTML = `
          <div><b>结果验证：</b>${uX} × ${uY} = <b>${prod}</b>（2n 位：<code>${binPad(P, n)} ${binPad(yReg, n)}</code>）</div>
          <table class="data-table mono"><thead><tr><th>步数</th><th>C</th><th>部分积 P</th><th>乘数 Y</th><th>操作说明</th></tr></thead><tbody>${rows.join('')}</tbody></table>
        `;
      } else if (type === 'booth') {
        const toU = v => ((v % (1 << n)) + (1 << n)) & mask;
        const xC = toU(X), negXC = toU(-X), yC = toU(Y);
        let P = 0, yReg = yC, yn1 = 0;
        const rows = [`<tr><td>初始</td><td>${binPad(P, n)}</td><td>${binPad(yReg, n)}</td><td>${yn1}</td><td>[X]补=${binPad(xC, n)}, [-X]补=${binPad(negXC, n)}</td></tr>`];
        for (let step = 1; step <= n; step++) {
          const yn = yReg & 1;
          const pair = `${yn}${yn1}`;
          let act = '';
          if (pair === '01') { P = (P + xC) & mask; act = '01 → P+[X]补'; }
          else if (pair === '10') { P = (P + negXC) & mask; act = '10 → P+[-X]补'; }
          else { act = `${pair} → 加 0`; }
          // Arithmetic right shift (P, yReg, yn1)
          const signP = (P >> (n - 1)) & 1;
          const pLsb = P & 1;
          yn1 = yReg & 1;
          yReg = ((pLsb << (n - 1)) | (yReg >> 1)) & mask;
          P = ((signP << (n - 1)) | (P >> 1)) & mask;
          rows.push(`<tr><td>第 ${step} 轮</td><td>${binPad(P, n)}</td><td>${binPad(yReg, n)}</td><td>${yn1}</td><td>${act}，算术右移 1 位</td></tr>`);
        }
        const raw2n = (P << n) | yReg;
        const signedProd = ((P >> (n - 1)) & 1) ? raw2n - (1 << (2 * n)) : raw2n;
        out.innerHTML = `
          <div><b>Booth 结果：</b><code>${binPad(P, n)} ${binPad(yReg, n)}</code> = <b>${signedProd}</b></div>
          <table class="data-table mono"><thead><tr><th>步数</th><th>部分积 P</th><th>乘数 Y</th><th>辅助位 Yn+1</th><th>双位判别与移位</th></tr></thead><tbody>${rows.join('')}</tbody></table>
        `;
      } else {
        const uX = Math.abs(X) & mask, uY = Math.abs(Y) & mask;
        if (uY === 0) { out.innerHTML = `<span style="color:var(--err)">除数不能为 0（触发除零异常）</span>`; return; }
        let R = 0, Q = uX;
        const rows = [`<tr><td>初始</td><td>${binPad(R, n)}</td><td>${binPad(Q, n)}</td><td>被除数零扩展为 2n 位 (R:Q)，除数 Y=${binPad(uY, n)} (${uY})</td></tr>`];
        for (let step = 1; step <= n; step++) {
          // Left shift (R, Q)
          const qMsb = (Q >> (n - 1)) & 1;
          R = ((R << 1) | qMsb) & mask;
          Q = (Q << 1) & mask;
          let act = '';
          if (R >= uY) {
            R = (R - uY) & mask;
            Q |= 1;
            act = `左移后 R≥Y → R-Y，上商 1`;
          } else {
            act = `左移后 R<Y → 恢复余数(不变)，上商 0`;
          }
          rows.push(`<tr><td>第 ${step} 轮</td><td>${binPad(R, n)}</td><td>${binPad(Q, n)}</td><td>${act}</td></tr>`);
        }
        out.innerHTML = `
          <div><b>结果验证：</b>${uX} ÷ ${uY} = 商 <b>${Q}</b>（<code>${binPad(Q, n)}</code>）余 <b>${R}</b>（<code>${binPad(R, n)}</code>）</div>
          <table class="data-table mono"><thead><tr><th>步数</th><th>余数寄存器 R</th><th>商寄存器 Q</th><th>操作说明</th></tr></thead><tbody>${rows.join('')}</tbody></table>
        `;
      }
    }

    el.querySelector('#aluRun').onclick = runAlu;
    el.querySelector('#mdRun').onclick = runMulDiv;
    runAlu();
    runMulDiv();
  }

  /* ==================== 3. Cache 地址划分与替换追踪 ==================== */
  function renderCache(el) {
    el.innerHTML = `
      <div class="tool-card">
        <h2>Cache 地址划分、总比特容量与 FIFO / LRU 访存追踪器</h2>
        <p class="tool-desc">输入常见 408 参数自动划分 <code>[Tag | Index | Offset]</code>，并逐次追踪块号访存序列命中与淘汰过程。</p>
        <div class="form-grid">
          <div class="field"><label>主存地址位数</label><input id="caAddr" type="number" value="32" style="width:88px"></div>
          <div class="field"><label>Cache 数据区 (KB)</label><input id="caSize" type="number" value="32" style="width:104px"></div>
          <div class="field"><label>块大小 (B)</label><input id="caBlock" type="number" value="64" style="width:90px"></div>
          <div class="field"><label>映射方式</label>
            <select id="caMap">
              <option value="1">直接映射 (1路)</option>
              <option value="2">2 路组相联</option>
              <option value="4" selected>4 路组相联</option>
              <option value="8">8 路组相联</option>
              <option value="0">全相联映射</option>
            </select>
          </div>
          <div class="field"><label>写策略</label>
            <select id="caWrite"><option value="wb" selected>写回法（+1位脏位）</option><option value="wt">全写法（无脏位）</option></select>
          </div>
          <div class="field"><label>tc / tm (ns)</label><input id="caTime" value="5, 100" style="width:96px"></div>
        </div>
        <div class="form-grid">
          <div class="field" style="flex:1;min-width:260px">
            <label>单组/Cache 块号访存序列（逗号或空格分隔，测试替换算法）</label>
            <input id="caSeq" value="0, 4, 0, 8, 4, 0, 12, 4">
          </div>
          <div class="field"><label>测试组容量（路数）</label><input id="caWays" type="number" value="2" min="1" max="16" style="width:84px"></div>
          <button class="icon-btn primary" id="caRun">计算并追踪</button>
        </div>
        <div class="result-box" id="caOut"></div>
      </div>
    `;

    function run() {
      const addrBits = parseInt(el.querySelector('#caAddr').value, 10) || 32;
      const cacheKB = parseFloat(el.querySelector('#caSize').value) || 32;
      const blockB = parseInt(el.querySelector('#caBlock').value, 10) || 64;
      const mapWays = parseInt(el.querySelector('#caMap').value, 10);
      const isWB = el.querySelector('#caWrite').value === 'wb';
      const [tc, tm] = (el.querySelector('#caTime').value || '5,100').split(/[,，\s]+/).map(Number);

      const offsetBits = Math.round(Math.log2(blockB));
      const lines = Math.round((cacheKB * 1024) / blockB);
      const ways = mapWays === 0 ? lines : mapWays;
      const sets = Math.max(1, Math.round(lines / ways));
      const indexBits = mapWays === 0 ? 0 : Math.round(Math.log2(sets));
      const tagBits = addrBits - indexBits - offsetBits;
      const dirtyBits = isWB ? 1 : 0;
      const lruBits = ways > 1 ? Math.round(Math.log2(ways)) : 0;
      const ctrlNoLru = tagBits + 1 + dirtyBits;
      const ctrlWithLru = ctrlNoLru + lruBits;
      const dataBits = lines * blockB * 8;
      const totalNoLru = dataBits + lines * ctrlNoLru;
      const totalWithLru = dataBits + lines * ctrlWithLru;

      // Simulate FIFO & LRU on sequence
      const seq = el.querySelector('#caSeq').value.split(/[,，\s]+/).filter(Boolean);
      const cap = Math.max(1, parseInt(el.querySelector('#caWays').value, 10) || 2);

      function sim(algo) {
        const buf = [];
        let hits = 0;
        const trace = [];
        for (const blk of seq) {
          const i = buf.indexOf(blk);
          if (i >= 0) {
            hits++;
            if (algo === 'LRU') { buf.splice(i, 1); buf.push(blk); }
            trace.push({ blk, hit: true, evict: '-', state: '[' + buf.join(', ') + ']' });
          } else {
            let evict = '-';
            if (buf.length >= cap) evict = buf.shift();
            buf.push(blk);
            trace.push({ blk, hit: false, evict, state: '[' + buf.join(', ') + ']' });
          }
        }
        return { hits, total: seq.length, trace };
      }

      const lru = sim('LRU');
      const fifo = sim('FIFO');
      const hRate = lru.total ? lru.hits / lru.total : 0;
      const amatSerial = (tc || 5) + (1 - hRate) * (tm || 100);
      const amatPara = hRate * (tc || 5) + (1 - hRate) * (tm || 100);

      el.querySelector('#caOut').innerHTML = `
        <div><b>① 主存地址结构（${addrBits} 位）：</b></div>
        <div class="bit-row">
          <span class="bit-box bit-s">Tag 标记：${tagBits} 位</span>
          <span class="bit-box bit-e">${mapWays === 0 ? '全相联无组号 (0 位)' : (mapWays === 1 ? 'Cache 行号' : '组号 Index') + '：' + indexBits + ' 位（' + sets + ' 组）'}</span>
          <span class="bit-box bit-m">块内偏移 Offset：${offsetBits} 位（${blockB} B）</span>
        </div>
        <div class="mono" style="margin:8px 0;line-height:1.75">
          <div>Cache 总行数 = ${cacheKB}KB / ${blockB}B = <b>${lines} 行</b></div>
          <div>每行标记阵列（不含替换位）= Tag(${tagBits}) + 有效位(1)${isWB ? ' + 脏位(1)' : ''} = <b>${ctrlNoLru} bit</b> → 总容量 = ${cacheKB}KB + ${lines}×${ctrlNoLru}bit = <b>${totalNoLru} bit (${(totalNoLru / 8).toFixed(1)} B)</b></div>
          ${lruBits ? `<div>若每行再加 LRU 替换位(${lruBits} bit)：每行 ${ctrlWithLru} bit → 总容量 = <b>${totalWithLru} bit (${(totalWithLru / 8).toFixed(1)} B)</b></div>` : ''}
        </div>
        <hr style="border:0;border-top:1px solid var(--border);margin:10px 0">
        <div><b>② 访存替换对比（容量=${cap}块，序列：<code>${esc(seq.join(', '))}</code>）：</b>
          LRU 命中 <b>${lru.hits}/${lru.total} (${(hRate * 100).toFixed(1)}%)</b> ｜
          FIFO 命中 <b>${fifo.hits}/${fifo.total} (${(fifo.total ? fifo.hits / fifo.total * 100 : 0).toFixed(1)}%)</b>
          ${tc && tm ? ` ｜ 按 LRU 命中率：串行 AMAT = <b>${amatSerial.toFixed(2)} ns</b>，并行 AMAT = <b>${amatPara.toFixed(2)} ns</b>` : ''}
        </div>
        <table class="data-table mono">
          <thead><tr><th>序号</th><th>访问块</th><th>LRU 结果</th><th>LRU 淘汰</th><th>LRU 组内(右最新)</th><th>FIFO 结果</th><th>FIFO 组内(右最新)</th></tr></thead>
          <tbody>${lru.trace.map((r, idx) => `
            <tr><td>${idx + 1}</td><td><b>${esc(r.blk)}</b></td>
            <td style="color:${r.hit ? 'var(--ok)' : 'var(--err)'}">${r.hit ? '命中' : '缺失'}</td><td>${esc(r.evict)}</td><td>${esc(r.state)}</td>
            <td style="color:${fifo.trace[idx].hit ? 'var(--ok)' : 'var(--err)'}">${fifo.trace[idx].hit ? '命中' : '缺失'}</td><td>${esc(fifo.trace[idx].state)}</td></tr>`).join('')}
          </tbody>
        </table>
      `;
    }

    el.querySelector('#caRun').onclick = run;
    run();
  }

  /* ==================== 4. OS 调度甘特图 + 银行家算法 ==================== */
  function renderOS(el) {
    el.innerHTML = `
      <div class="tool-card">
        <h2>A. CPU 调度算法甘特图 & 周转时间对比（FCFS / SJF / SRTF / HRRN / RR）</h2>
        <p class="tool-desc">每行一个进程，格式：<code>进程名, 到达时间, 服务时间</code>（英文逗号分隔）。</p>
        <div class="form-grid">
          <div class="field" style="flex:1;min-width:240px">
            <label>进程列表</label>
            <textarea id="osProcs" rows="4" class="mono">P1, 0, 7
P2, 2, 4
P3, 4, 1
P4, 5, 4</textarea>
          </div>
          <div class="field"><label>RR 时间片 q</label><input id="osQ" type="number" value="2" min="1" style="width:84px"></div>
          <button class="icon-btn primary" id="osSchedRun">生成五算法对比</button>
        </div>
        <div class="result-box" id="osSchedOut"></div>
      </div>

      <div class="tool-card">
        <h2>B. 银行家算法安全性检验（Need 矩阵 + 安全序列逐步推演）</h2>
        <p class="tool-desc">编辑 <code>Max</code>、<code>Allocation</code>（每行一个进程）与 <code>Available</code>，立即输出 <code>Need</code> 与逐步安全性检查过程。</p>
        <div class="form-grid">
          <div class="field"><label>Max 矩阵</label>
            <textarea id="bkMax" rows="5" class="mono" style="width:150px">7 5 3
3 2 2
9 0 2
2 2 2
4 3 3</textarea>
          </div>
          <div class="field"><label>Allocation 矩阵</label>
            <textarea id="bkAlloc" rows="5" class="mono" style="width:150px">0 1 0
2 0 0
3 0 2
2 1 1
0 0 2</textarea>
          </div>
          <div class="field"><label>Available 向量</label><input id="bkAvail" class="mono" value="3 3 2" style="width:140px"></div>
          <button class="icon-btn primary" id="bkRun">运行安全性检查</button>
        </div>
        <div class="result-box" id="bkOut"></div>
      </div>
    `;

    const COLORS = ['#2563eb', '#0f766e', '#d97706', '#7c3aed', '#dc2626', '#0891b2', '#65a30d'];

    function runSched() {
      const lines = el.querySelector('#osProcs').value.trim().split(/\n+/).filter(Boolean);
      const procs = lines.map((ln, idx) => {
        const [name, a, b] = ln.split(/[,，\s]+/);
        return { name: name || `P${idx + 1}`, arr: Number(a) || 0, burst: Math.max(1, Number(b) || 1), color: COLORS[idx % COLORS.length] };
      });
      const q = Math.max(1, parseInt(el.querySelector('#osQ').value, 10) || 2);

      function calcMetrics(segs) {
        const fin = {};
        segs.forEach(s => { if (s.name !== '空闲') fin[s.name] = Math.max(fin[s.name] || 0, s.end); });
        let sumT = 0, sumW = 0;
        const rows = procs.map(p => {
          const f = fin[p.name] || 0;
          const t = f - p.arr;
          const w = t / p.burst;
          sumT += t; sumW += w;
          return { ...p, fin: f, turn: t, wturn: w };
        });
        return { rows, avgT: sumT / procs.length, avgW: sumW / procs.length };
      }

      function simNonPreempt(mode) {
        const left = procs.map(p => ({ ...p }));
        let t = 0; const segs = [];
        while (left.length) {
          const ready = left.filter(p => p.arr <= t);
          if (!ready.length) {
            const nxt = Math.min(...left.map(p => p.arr));
            segs.push({ name: '空闲', start: t, end: nxt, color: '#94a3b8' });
            t = nxt; continue;
          }
          if (mode === 'FCFS') ready.sort((a, b) => a.arr - b.arr);
          else if (mode === 'SJF') ready.sort((a, b) => a.burst - b.burst || a.arr - b.arr);
          else ready.sort((a, b) => ((t - b.arr + b.burst) / b.burst) - ((t - a.arr + a.burst) / a.burst) || a.arr - b.arr);
          const pick = ready[0];
          segs.push({ name: pick.name, start: t, end: t + pick.burst, color: pick.color });
          t += pick.burst;
          left.splice(left.indexOf(pick), 1);
        }
        return segs;
      }

      function simSRTF() {
        const rem = procs.map(p => ({ ...p, left: p.burst }));
        let t = 0; const segs = [];
        while (rem.some(p => p.left > 0)) {
          const ready = rem.filter(p => p.left > 0 && p.arr <= t).sort((a, b) => a.left - b.left || a.arr - b.arr);
          if (!ready.length) {
            const nxt = Math.min(...rem.filter(p => p.left > 0).map(p => p.arr));
            segs.push({ name: '空闲', start: t, end: nxt, color: '#94a3b8' });
            t = nxt; continue;
          }
          const pick = ready[0];
          const last = segs[segs.length - 1];
          if (last && last.name === pick.name && last.end === t) last.end = t + 1;
          else segs.push({ name: pick.name, start: t, end: t + 1, color: pick.color });
          pick.left -= 1; t += 1;
        }
        return segs;
      }

      function simRR() {
        const pool = procs.map(p => ({ ...p, left: p.burst })).sort((a, b) => a.arr - b.arr);
        const queue = []; let idx = 0, t = 0; const segs = [];
        while (idx < pool.length || queue.length) {
          while (idx < pool.length && pool[idx].arr <= t) queue.push(pool[idx++]);
          if (!queue.length) {
            segs.push({ name: '空闲', start: t, end: pool[idx].arr, color: '#94a3b8' });
            t = pool[idx].arr; continue;
          }
          const pick = queue.shift();
          const run = Math.min(q, pick.left);
          segs.push({ name: pick.name, start: t, end: t + run, color: pick.color });
          t += run; pick.left -= run;
          while (idx < pool.length && pool[idx].arr <= t) queue.push(pool[idx++]);
          if (pick.left > 0) queue.push(pick);
        }
        return segs;
      }

      const algos = [
        ['FCFS 先来先服务', simNonPreempt('FCFS')],
        ['SJF 非抢占短作业优先', simNonPreempt('SJF')],
        ['SRTF 抢占式最短剩余时间', simSRTF()],
        ['HRRN 最高响应比优先', simNonPreempt('HRRN')],
        [`RR 时间片轮转 (q=${q})`, simRR()],
      ];

      el.querySelector('#osSchedOut').innerHTML = algos.map(([label, segs]) => {
        const m = calcMetrics(segs);
        const totalEnd = segs[segs.length - 1]?.end || 1;
        const bar = segs.map(s => {
          const w = ((s.end - s.start) / totalEnd * 100).toFixed(2);
          return `<div class="gantt-seg" style="width:${w}%;background:${s.color}" title="${s.name}: ${s.start}~${s.end}">${s.name} (${s.start}-${s.end})</div>`;
        }).join('');
        return `
          <div style="margin-bottom:14px">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <b>${label}</b>
              <span>平均周转时间 = <b>${m.avgT.toFixed(2)}</b> ｜ 平均带权周转 = <b>${m.avgW.toFixed(2)}</b></span>
            </div>
            <div class="gantt-bar">${bar}</div>
            <div class="mono" style="font-size:12px;color:var(--text2)">${m.rows.map(r => `${r.name}: 完=${r.fin} 周转=${r.turn} 带权=${r.wturn.toFixed(2)}`).join(' ｜ ')}</div>
          </div>
        `;
      }).join('');
    }

    function runBanker() {
      const parseMat = txt => txt.trim().split(/\n+/).map(ln => ln.trim().split(/[\s,]+/).map(Number));
      const Max = parseMat(el.querySelector('#bkMax').value);
      const Alloc = parseMat(el.querySelector('#bkAlloc').value);
      const Avail = el.querySelector('#bkAvail').value.trim().split(/[\s,]+/).map(Number);
      const out = el.querySelector('#bkOut');
      const n = Max.length, m = Avail.length;
      if (Alloc.length !== n) { out.innerHTML = `<span style="color:var(--err)">Max 与 Allocation 行数不一致</span>`; return; }

      const Need = Max.map((row, i) => row.map((v, j) => v - (Alloc[i][j] || 0)));
      const Work = [...Avail];
      const Finish = Array(n).fill(false);
      const seq = [];
      const steps = [];

      while (seq.length < n) {
        let found = false;
        for (let i = 0; i < n; i++) {
          if (!Finish[i] && Need[i].every((nd, j) => nd <= Work[j])) {
            const before = [...Work];
            for (let j = 0; j < m; j++) Work[j] += Alloc[i][j];
            Finish[i] = true;
            seq.push(`P${i}`);
            steps.push(`<tr><td>${seq.length}</td><td><b>P${i}</b></td><td>(${before.join(', ')})</td><td>(${Need[i].join(', ')})</td><td>(${Alloc[i].join(', ')})</td><td>(${Work.join(', ')})</td></tr>`);
            found = true;
            break;
          }
        }
        if (!found) break;
      }

      const safe = seq.length === n;
      out.innerHTML = `
        <div style="margin-bottom:8px">
          ${safe
            ? `<span class="tag-chip tag-ok" style="font-size:12.5px;padding:3px 8px">✅ 系统安全</span> 安全序列之一：<b>${seq.join(' → ')}</b>`
            : `<span class="tag-chip tag-err" style="font-size:12.5px;padding:3px 8px">❌ 系统处于不安全状态</span> 仅找到部分序列：${seq.join(' → ') || '无'}，剩余进程 Need 均大于当前 Work (${Work.join(', ')})`}
        </div>
        <table class="data-table mono">
          <thead><tr><th>步</th><th>选中进程</th><th>检查前 Work</th><th>Need</th><th>释放 Alloc</th><th>释放后 Work+Alloc</th></tr></thead>
          <tbody>${steps.join('') || '<tr><td colspan="6">无可满足进程</td></tr>'}</tbody>
        </table>
      `;
    }

    el.querySelector('#osSchedRun').onclick = runSched;
    el.querySelector('#bkRun').onclick = runBanker;
    runSched();
    runBanker();
  }

  return { renderToolsPage };
})();
