"""Compile only mathematical tokens, never an author-supplied TeX document."""
from __future__ import annotations

import re
from document import Problem

# There are intentionally no macro, file, dimension, link, package, colour,
# counter, reference, verbatim, or general environment primitives here.
_WORDS = frozenset("""
frac dfrac tfrac binom dbinom tbinom sqrt cfrac
sum prod coprod int iint iiint iiiint idotsint oint bigcup bigcap bigvee
bigwedge bigoplus bigotimes bigodot bigsqcup biguplus
sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth
exp log ln lg lim max min sup inf limsup liminf varlimsup varliminf
det dim gcd hom ker arg deg mod bmod pmod Pr operatorname
left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr
langle rangle lceil rceil lfloor rfloor lvert rvert lVert rVert vert Vert
lbrace rbrace lbrack rbrack lgroup rgroup
alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa
varkappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi
varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
partial infty nabla ell hbar hslash Re Im wp emptyset varnothing aleph beth
imath jmath forall exists nexists neg lnot top bot angle triangle square
blacksquare diamond circ bullet star ast cdot cdots ldots dots vdots ddots
times div cdotp pm mp oplus otimes odot oslash ominus
le ge leq geq leqslant geqslant neq ne sim simeq approx asymp propto
cong equiv ll gg prec succ preceq succeq preccurlyeq succcurlyeq
parallel nparallel perp mid nmid colon coloneqq eqqcolon
in ni notin not subset supset subseteq supseteq subsetneq supsetneq
cap cup sqcap sqcup setminus backslash land lor wedge vee
rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow
longrightarrow longleftarrow longleftrightarrow Longrightarrow Longleftarrow
Longleftrightarrow to gets mapsto longmapsto implies iff leftrightharpoons
uparrow downarrow updownarrow nearrow searrow swarrow nwarrow hookrightarrow
xrightarrow xleftarrow rightleftharpoons leadsto
bar hat check tilde vec dot ddot dddot ddddot acute grave breve prime
widehat widetilde overline underline overbrace underbrace overrightarrow
overleftarrow overset underset stackrel
mathrm mathit mathbf mathsf mathtt mathcal mathbb mathfrak mathrm boldsymbol
text textrm textit textbf textsf textnormal mathop mathrel mathbin mathord
displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits
quad qquad enspace thinspace
""".split())
_ENV = frozenset('matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix cases aligned gathered smallmatrix'.split())
_ENV_TOKEN = re.compile(r'\\(begin|end)\{([a-zA-Z]+)\}')
_COMMAND = re.compile(r'\\([A-Za-z]+|[,;:! |{}%#$&_\\])')
# Row spacing is the only length accepted. Never pass through arbitrary
# dimensions, control sequences or an unbounded optional argument.
_ROW_GAP = re.compile(r' *\[ *([0-9]{1,2}(?:\.[0-9]{1,2})?) *(pt|em|ex) *\]')
_GAP_LIMITS = {'pt': 12, 'em': 1, 'ex': 2}
_LETTERS = re.compile(r"[A-Za-z0-9+\-*/=<>.,:;?!|()\[\]_^' ]")
_SYMBOLS = {'−':'-', '×':r'\times ', '÷':r'\div ', '±':r'\pm ', '·':r'\cdot ',
            '≤':r'\leq ', '≥':r'\geq ', '≠':r'\ne ', '≈':r'\approx ', '…':r'\ldots ',
            '∞':r'\infty ', '→':r'\to ', '∑':r'\sum ', '∫':r'\int ', '∂':r'\partial ',
            '∈':r'\in ', '∉':r'\notin ', '∇':r'\nabla ', '°':r'{}^{\circ}',
            '∠':r'\angle ', '∝':r'\propto ', 'ℝ':r'\mathbb{R}', 'ℤ':r'\mathbb{Z}',
            'ℕ':r'\mathbb{N}', 'ℂ':r'\mathbb{C}', 'ℚ':r'\mathbb{Q}', '′':"'"}
_SYMBOLS.update({k:'\\'+v+' ' for k,v in zip(
    'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΥΦΨΩ',
    'alpha beta gamma delta varepsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(),
    strict=True)})


def _invalid():
    raise Problem('MATH_TEX', '数学式含未支持的命令、环境或符号。请检查公式源，未把它作为 TeX 指令执行。')


def expression(source):
    """Validate again at the TeX boundary, including assets from old caches."""
    if not isinstance(source, str) or len(source) > 4104:
        _invalid()
    for start,end in [(r'\[',r'\]'),(r'\(',r'\)'),('$$','$$'),('$','$')]:
        if source.startswith(start) and source.endswith(end):
            body = source[len(start):-len(end)].strip()
            break
    else:
        _invalid()
    # TeX rewrites ^^ *before* tokenisation, even inside comments.
    if not body or '^^' in body or len(body)>4096:
        _invalid()
    body = re.sub(r'[\r\n\t ]+', ' ', body)
    out, stack = [], []
    pos = envs = 0
    while pos < len(body):
        if len(stack)>52:
            _invalid()
        ch = body[pos]
        if ch == '\\':
            env = _ENV_TOKEN.match(body,pos)
            if env:
                op, name = env.groups()
                if name not in _ENV:
                    _invalid()
                if op == 'begin':
                    stack.append(name)
                    envs += 1
                else:
                    if not stack or stack.pop()!=name:
                        _invalid()
                    envs -= 1
                out.append(env.group())
                pos = env.end()
                continue
            cmd = _COMMAND.match(body,pos)
            if not cmd or (cmd[1].isalpha() and cmd[1] not in _WORDS):
                _invalid()
            out.append(cmd.group())
            pos = cmd.end()
            if cmd[1] == '\\':
                tail = body[pos:].lstrip()
                # A starred break can consume a following optional dimension too.
                if not envs or tail.startswith('*'):
                    _invalid()
                if tail.startswith('['):
                    gap = _ROW_GAP.match(body, pos)
                    if not gap or float(gap[1]) > _GAP_LIMITS[gap[2]]:
                        _invalid()
                    out.append('[' + gap[1] + gap[2] + ']')
                    pos = gap.end()
            if cmd[1].isalpha() and pos<len(body) and not body[pos].isascii():
                out.append(' ')
            continue
        if ch=='{':
            stack.append('{')
        elif ch=='}':
            if not stack or stack.pop()!='{':
                _invalid()
        elif ch=='&':
            if not envs:
                _invalid()
        elif ch in _SYMBOLS:
            ch = _SYMBOLS[ch]
        elif not (_LETTERS.fullmatch(ch) or '\u3400' <= ch <= '\u9fff' or ch in '，。；、：（）'):
            _invalid()
        out.append(ch)
        pos += 1
    result = ''.join(out)
    if stack or '^^' in result:
        _invalid()
    return result


def formula(source, display=False, label=None):
    body = expression(source)
    if label is not None:
        if not display or not isinstance(label, str) or not re.fullmatch(
                r'[A-Za-z0-9\u3400-\u9fff.():,，：（） \-–]{1,34}', label):
            _invalid()
        body += r' \tag*{' + label + '}'
    if display:
        return '\\[\n    ' + body + '\n\\]'
    return r'\(' + body + r'\)'
