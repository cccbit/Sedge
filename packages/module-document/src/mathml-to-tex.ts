/**
 * 轻量纯函数 MathML → LaTeX 转换器。
 * 用于兼容不含 `<annotation encoding="application/x-tex">` 的纯 MathML 页面（如部分 DeepSeek / 浏览器渲染输出）。
 */

const SYMBOL_MAP: Record<string, string> = {
  '×': '\\times ',
  '÷': '\\div ',
  '±': '\\pm ',
  '∓': '\\mp ',
  '·': '\\cdot ',
  '⋅': '\\cdot ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≠': '\\ne ',
  '≈': '\\approx ',
  '≡': '\\equiv ',
  '∞': '\\infty ',
  '∑': '\\sum ',
  '∏': '\\prod ',
  '∫': '\\int ',
  '∬': '\\iint ',
  '∭': '\\iiint ',
  '∮': '\\oint ',
  '∂': '\\partial ',
  '∇': '\\nabla ',
  '∈': '\\in ',
  '∉': '\\notin ',
  '⊂': '\\subset ',
  '⊆': '\\subseteq ',
  '⊃': '\\supset ',
  '⊇': '\\supseteq ',
  '∪': '\\cup ',
  '∩': '\\cap ',
  '∅': '\\emptyset ',
  '∀': '\\forall ',
  '∃': '\\exists ',
  '¬': '\\neg ',
  '∧': '\\land ',
  '∨': '\\lor ',
  '⇒': '\\Rightarrow ',
  '⇔': '\\Leftrightarrow ',
  '→': '\\to ',
  '←': '\\leftarrow ',
  '↔': '\\leftrightarrow ',
  '↦': '\\mapsto ',
  '°': '^\\circ ',
  '′': "'",
  '″': "''",
  '−': '-',
  '–': '-',
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\epsilon ',
  'ϵ': '\\varepsilon ',
  'ζ': '\\zeta ',
  'η': '\\eta ',
  'θ': '\\theta ',
  'ϑ': '\\vartheta ',
  'ι': '\\iota ',
  'κ': '\\kappa ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'ν': '\\nu ',
  'ξ': '\\xi ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'τ': '\\tau ',
  'υ': '\\upsilon ',
  'φ': '\\phi ',
  'ϕ': '\\varphi ',
  'χ': '\\chi ',
  'ψ': '\\psi ',
  'ω': '\\omega ',
  'Γ': '\\Gamma ',
  'Δ': '\\Delta ',
  'Θ': '\\Theta ',
  'Λ': '\\Lambda ',
  'Ξ': '\\Xi ',
  'Π': '\\Pi ',
  'Σ': '\\Sigma ',
  'Υ': '\\Upsilon ',
  'Φ': '\\Phi ',
  'Ψ': '\\Psi ',
  'Ω': '\\Omega ',
  '…': '\\ldots ',
  '⋯': '\\cdots ',
  '⋮': '\\vdots ',
  '⋱': '\\ddots ',
  '\u2061': '', // Function Application (invisible)
  '\u2062': '', // Invisible Times
  '\u2063': '', // Invisible Separator
};

const OVER_ACCENT_MAP: Record<string, string> = {
  '^': '\\hat',
  'ˆ': '\\hat',
  '~': '\\tilde',
  '˜': '\\tilde',
  '¯': '\\bar',
  '‾': '\\overline',
  '→': '\\vec',
  '⃗': '\\vec',
  '.': '\\dot',
  '˙': '\\dot',
  '¨': '\\ddot',
  '˘': '\\breve',
  'ˇ': '\\check',
};

function mapSymbols(raw: string): string {
  let out = '';
  for (const ch of raw) {
    out += SYMBOL_MAP[ch] ?? ch;
  }
  return out;
}

function getElementChildren(el: Element): Element[] {
  return Array.from(el.children);
}

function convertNode(el: Element): string {
  const tag = el.localName.toLowerCase();

  switch (tag) {
    case 'math':
    case 'mrow':
    case 'mstyle':
    case 'mpadded':
    case 'mphantom':
    case 'menclose': {
      return getElementChildren(el).map(convertNode).join('');
    }

    case 'semantics': {
      const ann = el.querySelector('annotation[encoding="application/x-tex"]');
      if (ann?.textContent?.trim()) {
        return ann.textContent.trim();
      }
      const first = getElementChildren(el).find((c) => c.localName.toLowerCase() !== 'annotation' && c.localName.toLowerCase() !== 'annotation-xml');
      return first ? convertNode(first) : '';
    }

    case 'annotation':
    case 'annotation-xml':
      return '';

    case 'mi': {
      const text = (el.textContent ?? '').trim();
      if (!text) return '';
      const mapped = mapSymbols(text);
      // 多字母数学函数名（如 sin, cos, lim, log）转为 \operatorname 或直接输出
      if (/^[a-zA-Z]{2,}$/.test(mapped)) {
        const knownFuncs = new Set([
          'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
          'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd',
        ]);
        return knownFuncs.has(mapped) ? `\\${mapped} ` : `\\mathrm{${mapped}}`;
      }
      return mapped;
    }

    case 'mn':
      return (el.textContent ?? '').trim();

    case 'mo': {
      const text = (el.textContent ?? '').trim();
      if (!text) return '';
      return mapSymbols(text);
    }

    case 'mtext': {
      const text = (el.textContent ?? '').replace(/[\u200B\uFEFF]/g, '');
      if (!text.trim()) return '';
      return `\\text{${text}}`;
    }

    case 'mspace':
      return '\\,';

    case 'mfrac': {
      const [num, den] = getElementChildren(el);
      if (!num || !den) return '';
      return `\\frac{${convertNode(num)}}{${convertNode(den)}}`;
    }

    case 'msqrt': {
      const inner = getElementChildren(el).map(convertNode).join('');
      return `\\sqrt{${inner}}`;
    }

    case 'mroot': {
      const [base, index] = getElementChildren(el);
      if (!base) return '';
      if (!index) return `\\sqrt{${convertNode(base)}}`;
      return `\\sqrt[${convertNode(index)}]{${convertNode(base)}}`;
    }

    case 'msup': {
      const [base, sup] = getElementChildren(el);
      if (!base || !sup) return '';
      return `${convertNode(base)}^{${convertNode(sup)}}`;
    }

    case 'msub': {
      const [base, sub] = getElementChildren(el);
      if (!base || !sub) return '';
      return `${convertNode(base)}_{${convertNode(sub)}}`;
    }

    case 'msubsup': {
      const [base, sub, sup] = getElementChildren(el);
      if (!base) return '';
      const subTex = sub ? `_{${convertNode(sub)}}` : '';
      const supTex = sup ? `^{${convertNode(sup)}}` : '';
      return `${convertNode(base)}${subTex}${supTex}`;
    }

    case 'mover': {
      const [base, over] = getElementChildren(el);
      if (!base || !over) return '';
      const overRaw = (over.textContent ?? '').trim();
      const accentCmd = OVER_ACCENT_MAP[overRaw];
      if (accentCmd) {
        return `${accentCmd}{${convertNode(base)}}`;
      }
      return `\\overset{${convertNode(over)}}{${convertNode(base)}}`;
    }

    case 'munder': {
      const [base, under] = getElementChildren(el);
      if (!base || !under) return '';
      const baseTex = convertNode(base).trim();
      if (/^\\(sum|prod|lim|int|max|min|inf|sup)\b/.test(baseTex)) {
        return `${baseTex}_{${convertNode(under)}}`;
      }
      if ((under.textContent ?? '').trim() === '_') {
        return `\\underline{${baseTex}}`;
      }
      return `\\underset{${convertNode(under)}}{${baseTex}}`;
    }

    case 'munderover': {
      const [base, under, over] = getElementChildren(el);
      if (!base) return '';
      const baseTex = convertNode(base).trim();
      const underTex = under ? `_{${convertNode(under)}}` : '';
      const overTex = over ? `^{${convertNode(over)}}` : '';
      return `${baseTex}${underTex}${overTex}`;
    }

    case 'mfenced': {
      const open = el.getAttribute('open') ?? '(';
      const close = el.getAttribute('close') ?? ')';
      const sep = el.getAttribute('separators') ?? ',';
      const items = getElementChildren(el).map(convertNode);
      const left = open === '{' ? '\\{' : open;
      const right = close === '}' ? '\\}' : close;
      return `\\left${left}${items.join(sep)}\\right${right}`;
    }

    case 'mtable': {
      const rows = getElementChildren(el)
        .filter((r) => r.localName.toLowerCase() === 'mtr' || r.localName.toLowerCase() === 'mlabeledtr')
        .map((row) =>
          getElementChildren(row)
            .filter((c) => c.localName.toLowerCase() === 'mtd')
            .map(convertNode)
            .join(' & ')
        );
      if (rows.length === 0) return '';
      return `\\begin{matrix} ${rows.join(' \\\\ ')} \\end{matrix}`;
    }

    case 'mtr':
    case 'mlabeledtr':
      return getElementChildren(el).map(convertNode).join(' & ');

    case 'mtd':
      return getElementChildren(el).map(convertNode).join('');

    default: {
      const children = getElementChildren(el);
      if (children.length > 0) {
        return children.map(convertNode).join('');
      }
      return mapSymbols((el.textContent ?? '').trim());
    }
  }
}

/**
 * 将 `<math>` DOM 元素转换为规范化的 LaTeX 源码字符串。
 */
export function mathmlElementToTex(mathEl: Element): string {
  const raw = convertNode(mathEl);
  return raw.replace(/\s{2,}/g, ' ').trim();
}
