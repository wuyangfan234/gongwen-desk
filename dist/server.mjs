import { createRequire as __gdCreateRequire } from 'node:module'; const require = __gdCreateRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = Symbol.for("yaml.alias");
    var DOC = Symbol.for("yaml.document");
    var MAP = Symbol.for("yaml.map");
    var PAIR = Symbol.for("yaml.pair");
    var SCALAR = Symbol.for("yaml.scalar");
    var SEQ = Symbol.for("yaml.seq");
    var NODE_TYPE = Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = Symbol("break visit");
    var SKIP = Symbol("skip children");
    var REMOVE = Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path) {
      const ctrl = callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visit_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = visit_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path) {
      const ctrl = await callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visitAsync_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path) {
      if (typeof visitor === "function")
        return visitor(key, node, path);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path);
      return void 0;
    }
    function replaceNode(key, path, node) {
      const parent = path[path.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
      let v = value;
      for (let i = path.length - 1; i >= 0; --i) {
        const k = path[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key, ...rest] = path;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key, ...rest] = path;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key, ...rest] = path;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str7) => str7.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str7, indent, comment) => str7.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str7.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text2, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text2;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text2.length <= endStep)
        return text2;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text2, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text2[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text2[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text2, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text2[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text2[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text2;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text2;
      if (onFold)
        onFold();
      let res = text2.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text2.length;
        if (fold === 0)
          res = `
${indent}${text2.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text2[fold]}\\`;
          res += `
${indent}${text2.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text2, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text2[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text2[++i];
        } else {
          do {
            ch = text2[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text2[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str7) => /^(%|---|\.\.\.)/m.test(str7);
    function lineLengthOverLimit(str7, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str7.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str7[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str7 = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str7 += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str7 += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str7 += "\\0";
                    break;
                  case "0007":
                    str7 += "\\a";
                    break;
                  case "000b":
                    str7 += "\\v";
                    break;
                  case "001b":
                    str7 += "\\e";
                    break;
                  case "0085":
                    str7 += "\\N";
                    break;
                  case "00a0":
                    str7 += "\\_";
                    break;
                  case "2028":
                    str7 += "\\L";
                    break;
                  case "2029":
                    str7 += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str7 += "\\x" + code.substr(2);
                    else
                      str7 += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str7 += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str7 += "\n";
                  i += 2;
                }
                str7 += indent;
                if (json[i + 2] === " ")
                  str7 += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str7 = start ? str7 + json.slice(start) : json;
      return implicitKey ? str7 : foldFlowLines.foldFlowLines(str7, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str7 = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str7);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str7 : foldFlowLines.foldFlowLines(str7, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str7 = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str7;
      return identity.isScalar(node) || str7[0] === "{" || str7[0] === "[" ? `${props} ${str7}` : `${props}
${ctx.indent}${str7}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str7 = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str7.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str7 === "" ? "?" : explicitKey ? `? ${str7}` : str7;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str7 = `? ${str7}`;
        if (keyComment && !keyCommentDone) {
          str7 += stringifyComment.lineComment(str7, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str7;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str7 += stringifyComment.lineComment(str7, ctx.indent, commentString(keyComment));
        str7 = `? ${str7}
${indent}:`;
      } else {
        str7 = `${str7}:`;
        if (keyComment)
          str7 += stringifyComment.lineComment(str7, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str7.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str7 += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str7 += stringifyComment.lineComment(str7, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str7;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str8 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str8 += stringifyComment.lineComment(str8, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str8);
      }
      let str7;
      if (lines.length === 0) {
        str7 = flowChars.start + flowChars.end;
      } else {
        str7 = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str7 += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str7 += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str7;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str7 = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str7.includes("\n"));
        if (i < items.length - 1) {
          str7 += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str7.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str7 += ",";
          }
        }
        if (comment)
          str7 += stringifyComment.lineComment(str7, itemIndent, commentString(comment));
        lines.push(str7);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str7 = start;
          for (const line of lines)
            str7 += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str7}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str7) => str7,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str7) => new Scalar.Scalar(str7[0] === "t" || str7[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num2 = typeof value === "number" ? value : Number(value);
      if (!isFinite(num2))
        return isNaN(num2) ? ".nan" : num2 < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str7) => str7.slice(-3).toLowerCase() === "nan" ? NaN : str7[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str7) => parseFloat(str7),
      stringify(node) {
        const num2 = Number(node.value);
        return isFinite(num2) ? num2.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str7) {
        const node = new Scalar.Scalar(parseFloat(str7));
        const dot = str7.indexOf(".");
        if (dot !== -1 && str7[str7.length - 1] === "0")
          node.minFractionDigits = str7.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str7, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str7) : parseInt(str7.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str7) => str7,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str7) => str7 === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str7, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str7) : parseInt(str7, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str7) => parseFloat(str7),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str7, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str7)}`);
        return str7;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str7 = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str7.length);
          for (let i = 0; i < str7.length; ++i)
            buffer[i] = str7.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str7;
        if (typeof node_buffer.Buffer === "function") {
          str7 = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s2 = "";
          for (let i = 0; i < buf.length; ++i)
            s2 += String.fromCharCode(buf[i]);
          str7 = btoa(s2);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str7.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str7.substr(o, lineWidth);
          }
          str7 = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str7 }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str7) => str7.slice(-3).toLowerCase() === "nan" ? NaN : str7[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str7) => parseFloat(str7.replace(/_/g, "")),
      stringify(node) {
        const num2 = Number(node.value);
        return isFinite(num2) ? num2.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str7) {
        const node = new Scalar.Scalar(parseFloat(str7.replace(/_/g, "")));
        const dot = str7.indexOf(".");
        if (dot !== -1) {
          const f = str7.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str7, offset, radix, { intAsBigInt }) {
      const sign = str7[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str7 = str7.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str7 = `0b${str7}`;
            break;
          case 8:
            str7 = `0o${str7}`;
            break;
          case 16:
            str7 = `0x${str7}`;
            break;
        }
        const n2 = BigInt(str7);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str7, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str7 = value.toString(radix);
        return value < 0 ? "-" + prefix + str7.substr(1) : prefix + str7;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str7, _onError, opt) => intResolve(str7, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str7, asBigInt) {
      const sign = str7[0];
      const parts = sign === "-" || sign === "+" ? str7.substring(1) : str7;
      const num2 = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num2(60) + num2(p), num2(0));
      return sign === "-" ? num2(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num2 = (n) => n;
      if (typeof value === "bigint")
        num2 = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num2(-1);
      }
      const _60 = num2(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str7, _onError, { intAsBigInt }) => parseSexagesimal(str7, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str7) => parseSexagesimal(str7, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str7) {
        const match = str7.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s2 = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s2}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "…" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "…";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "…\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep: sep2, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep2?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep2) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep2 ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep2, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep2 = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep2 + cb;
              sep2 = "";
              break;
            }
            case "newline":
              if (comment)
                sep2 += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep: sep2, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep2?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep2 && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep2 && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep2, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep2 ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep2)
                for (const st of sep2) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep2, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep2 = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep2 + indent.slice(trimIndent) + content;
          sep2 = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep2 === " ")
            sep2 = "\n";
          else if (!prevMoreIndented && sep2 === "\n")
            sep2 = "\n\n";
          value += sep2 + indent.slice(trimIndent) + content;
          sep2 = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep2 === "\n")
            value += "\n";
          else
            sep2 = "\n";
        } else {
          value += sep2 + content;
          sep2 = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep2 = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep2 === "\n")
            res += sep2;
          else
            sep2 = "\n";
        } else {
          res += sep2 + lm;
          sep2 = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep2 + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "",
      // Unicode next line
      _: " ",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep: sep2, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep2)
        for (const st of sep2)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = Symbol("break visit");
    var SKIP = Symbol("skip children");
    var REMOVE = Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field, index] of path) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
      const field = path[path.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path, item, visitor) {
      let ctrl = visitor(item, path);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
    }
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s2 = this.peek(3);
          if ((s2 === "---" || s2 === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s2 === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s2 = this.buffer.slice(this.pos, i);
        if (s2) {
          yield s2;
          this.pos += s2.length;
          return s2.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep2;
          if (scalar.end) {
            sep2 = scalar.end;
            sep2.push(this.sourceToken);
            delete scalar.end;
          } else
            sep2 = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep: sep2 }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep2 = it.sep;
                  sep2.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep: sep2 }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep2 = fc.end.splice(1, fc.end.length);
            sep2.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep: sep2 }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// src/server/index.mjs
import { execFile as execFile4 } from "node:child_process";
import { join as join10 } from "node:path";
import { randomBytes, createHash as createHash5 } from "node:crypto";

// contracts/plugin.json
var plugin_default = {
  schemaVersion: 1,
  description: "公文写作台 v0.10.0：角色与模型分工 RPC（roles.get/roles.save/role.resolve/role.override，#21）、文稿库 RPC（列表、新建、读取、保存、历史、改标题、阶段、冻结、另起新稿、导入）、出件 RPC（导出 Word、写作说明、下载）、修改库 RPC（列表、逐条接受或拒绝、换模型重写 change.rewrite_with，#22）、用量与采纳统计 RPC（usage.stats，#22）、文体预设 RPC（preset.list/get/save/remove/add_samples/extract，#23）、上下文包 RPC（context.preview，#23）、归档与稿库检索 RPC（doc.archive/doc.search/doc.reindex，#26）、设为范文 RPC（sample.from_doc，#26）、派生 PPT RPC（ppt.prepare/ppt.save/ppt.download，#26）、排除规则 RPC（source.exclude，#26）、数据源 RPC（source.list/save/test/reindex，#24）、核实与润色 RPC（verify.start/get/ack/sources、gate.pass、check.run、doc.diff、ledger.get/save、opinion.list/add/adopt/dismiss，#25）、对话准备 RPC，以及供助手调用的 4 个 MCP tools（get_document、propose_changes、search_local、submit_review）。正文只存文稿仓库文件，不存插件存储。",
  models: {
    empty: { type: "null", description: "无参数请求；前端省略 RPC input 时宿主传入 null。" },
    docId: {
      type: "object",
      description: "按稿件 ID 指定一篇稿。",
      properties: {
        id: { type: "string", description: "稿件 ID，即文稿目录名，形如 2026-12-02-标题。", minLength: 1, maxLength: 120 }
      },
      required: ["id"],
      additionalProperties: false
    },
    docSummary: {
      type: "object",
      description: "文稿列表中的一条。",
      properties: {
        id: { type: "string", description: "稿件 ID。", maxLength: 120 },
        title: { type: "string", description: "稿件标题。", maxLength: 200 },
        preset: { type: "string", description: "文体预设 ID；第 1 期固定 blank。", maxLength: 60 },
        stage: { type: "string", description: "当前阶段。", enum: ["new", "draft", "verify", "polish", "frozen", "archived"] },
        updated_at: { type: "string", description: "最近修改时间，ISO 8601（UTC）。", maxLength: 40 },
        pending: { type: "integer", description: "待处理修改条数。", minimum: 0 },
        project: { type: "string", description: "#26 所属项目（meta.project）；未填为空字符串。归档页按项目筛选。", maxLength: 200 },
        frozen_at: { type: "string", description: "#26 定稿时间（ISO 8601）；未定稿省略。", maxLength: 40 },
        archived_at: { type: "string", description: "#26 归档时间（ISO 8601）；未归档省略。", maxLength: 40 }
      },
      required: ["id", "title", "preset", "stage", "updated_at", "pending"],
      additionalProperties: false
    },
    docListInput: {
      type: "object",
      description: "doc.list 查询条件。",
      properties: {
        stage: { type: "string", description: "只列出该阶段；省略列出全部。", enum: ["new", "draft", "verify", "polish", "frozen", "archived"] },
        limit: { type: "integer", description: "每页条数，1–200。", minimum: 1, maximum: 200 },
        cursor: { type: "string", description: "上一页返回的 next，省略从头开始。", maxLength: 20 }
      },
      required: ["limit"],
      additionalProperties: false
    },
    docListOutput: {
      type: "object",
      description: "按最近修改时间倒序的文稿列表。",
      properties: {
        items: { type: "array", description: "本页文稿。", maxItems: 200, items: { type: "object", description: "文稿列表中的一条。", properties: {
          id: { type: "string", description: "稿件 ID。", maxLength: 120 },
          title: { type: "string", description: "稿件标题。", maxLength: 200 },
          preset: { type: "string", description: "文体预设 ID。", maxLength: 60 },
          stage: { type: "string", description: "当前阶段。", enum: ["new", "draft", "verify", "polish", "frozen", "archived"] },
          updated_at: { type: "string", description: "最近修改时间，ISO 8601（UTC）。", maxLength: 40 },
          pending: { type: "integer", description: "待处理修改条数。", minimum: 0 },
          project: { type: "string", description: "#26 所属项目（meta.project）；未填为空字符串。归档页按项目筛选。", maxLength: 200 },
          frozen_at: { type: "string", description: "#26 定稿时间（ISO 8601）；未定稿省略。", maxLength: 40 },
          archived_at: { type: "string", description: "#26 归档时间（ISO 8601）；未归档省略。", maxLength: 40 }
        }, required: ["id", "title", "preset", "stage", "updated_at", "pending"], additionalProperties: false } },
        next: { type: "string", description: "下一页游标；没有更多时省略。", maxLength: 20 },
        root: { type: "string", description: "稿件仓库根目录的绝对路径。", maxLength: 1e3 }
      },
      required: ["items", "root"],
      additionalProperties: false
    },
    docCreateInput: {
      type: "object",
      description: "新建一篇稿。三种起稿方式：brief 按需求起草、outline 按提纲扩写、import 导入 Markdown。",
      properties: {
        title: { type: "string", description: "稿件标题，1–200 字符。", minLength: 1, maxLength: 200 },
        preset: { type: "string", description: "文体预设 ID（presets/<id>）；blank 为出厂空白。不校验是否存在（兼容旧稿与手写 ID）：拼上下文包时找不到的按空白拼装，并在「引用内容」里如实标注。", minLength: 1, maxLength: 60 },
        start_mode: { type: "string", description: "起稿方式。", enum: ["brief", "outline", "import"] },
        brief: { type: "string", description: "需求或提纲原文，brief/outline 用；写入 meta.yaml，供首轮对话引用。", maxLength: 2e4 },
        import_markdown: { type: "string", description: "import 时的 Markdown 正文，作为 draft.md 初稿，原文另存 origin/。最多 600000 字符。", maxLength: 6e5 },
        import_name: { type: "string", description: "import 时原件文件名，用于 origin/ 下的存档名。", maxLength: 200 }
      },
      required: ["title", "preset", "start_mode"],
      additionalProperties: false
    },
    docCreateOutput: {
      type: "object",
      description: "新建结果。",
      properties: {
        id: { type: "string", description: "新稿件 ID。", maxLength: 120 },
        commit: { type: "string", description: "建稿提交的 Git SHA。", maxLength: 64 }
      },
      required: ["id", "commit"],
      additionalProperties: false
    },
    docMeta: {
      type: "object",
      description: "meta.yaml 的对外视图；缺省值用空字符串表示。",
      properties: {
        id: { type: "string", description: "稿件 ID。", maxLength: 120 },
        title: { type: "string", description: "标题。", maxLength: 200 },
        preset: { type: "string", description: "文体预设 ID。", maxLength: 60 },
        project: { type: "string", description: "所属项目，可空字符串。", maxLength: 200 },
        stage: { type: "string", description: "当前阶段。", enum: ["new", "draft", "verify", "polish", "frozen", "archived"] },
        start_mode: { type: "string", description: "起稿方式：brief/outline/import 由 doc.create 建稿；fork 由 doc.fork 以定稿为底另起。", enum: ["brief", "outline", "import", "fork"] },
        brief: { type: "string", description: "起稿需求或提纲原文，可空字符串；import 与 fork（另起新稿不沿用底稿的 brief）为空字符串。", maxLength: 2e4 },
        session_id: { type: "string", description: "当前绑定的宿主会话 ID（即 agent 字段所指 Agent 的会话；助手工具只接受这条会话的调用）；未建对话时为空字符串。", maxLength: 200 },
        agent: { type: "string", description: "#15 session_id 所属的执行 Agent：hermes=Hermes、dsh=DeepSeek Harness；ekko 只出现在 #55 之前的旧稿里（内置 Ekko 当时的会话，#55 已从写作台卸载，读到照常显示、不再续用）。旧稿 meta.yaml 没有该键时为 ekko。", enum: ["ekko", "hermes", "dsh"] },
        agent_sessions: {
          type: "object",
          description: "#15 本稿每个执行 Agent 各自的宿主会话 ID；没建过会话的 Agent 不出现。旧稿只有 session_id 时读出为 {ekko: session_id}；未建对话时为空对象。",
          properties: {
            ekko: { type: "string", description: "#55 之前内置 Ekko 的会话 ID（只为读旧稿保留，写作台不再续用、也不再新写）。", maxLength: 200 },
            hermes: { type: "string", description: "Hermes 的会话 ID。", maxLength: 200 },
            dsh: { type: "string", description: "DeepSeek Harness 的会话 ID。", maxLength: 200 }
          },
          required: [],
          additionalProperties: false
        },
        body_hash: { type: "string", description: "draft.md 的 SHA-256。", maxLength: 64 },
        created_at: { type: "string", description: "建稿时间，ISO 8601（UTC）。", maxLength: 40 },
        updated_at: { type: "string", description: "最近修改时间，ISO 8601（UTC）。", maxLength: 40 },
        frozen_at: { type: "string", description: "冻结时间；未冻结为空字符串。", maxLength: 40 },
        frozen_commit: { type: "string", description: "冻结提交 SHA；未冻结为空字符串。", maxLength: 64 },
        forked_from: { type: "string", description: "另起新稿时的底稿 ID（meta.yaml forked_from.id）；不是另起的稿为空字符串。", maxLength: 120 },
        forked_from_commit: { type: "string", description: "底稿的冻结提交 SHA（meta.yaml forked_from.commit）；不是另起的稿为空字符串。", maxLength: 64 },
        archived_at: { type: "string", description: "#26 归档时间（ISO 8601）；未归档省略。", maxLength: 40 },
        archived_commit: { type: "string", description: "#26 归档提交 SHA；未归档省略。", maxLength: 64 },
        path: { type: "string", description: "稿件目录绝对路径。", maxLength: 1e3 }
      },
      required: ["id", "title", "preset", "project", "stage", "start_mode", "brief", "session_id", "agent", "agent_sessions", "body_hash", "created_at", "updated_at", "frozen_at", "frozen_commit", "forked_from", "forked_from_commit", "path"],
      additionalProperties: false
    },
    changeItem: {
      type: "object",
      description: "一条修改。quote 为空字符串表示在文末追加 after。",
      properties: {
        id: { type: "string", description: "轮内编号，c1、c2…", maxLength: 20 },
        para: { type: "integer", description: "提出时引用的段号，从 1 开始；0 表示追加。", minimum: 0 },
        quote: { type: "string", description: "原文片段：被替换的连续原文，须在正文中逐字存在。", maxLength: 2e4 },
        after: { type: "string", description: "修改后文本。", maxLength: 1e5 },
        reason: { type: "string", description: "修改理由。", maxLength: 2e3 },
        basis: { type: "string", description: "依据，可空字符串。", maxLength: 500 },
        status: { type: "string", description: "pending 待处理、accepted 已接受、rejected 已拒绝、blocked 被校验拦截、stale 原文片段已不存在（失效，不猜位置）。", enum: ["pending", "accepted", "rejected", "blocked", "stale"] },
        decided_at: { type: "string", description: "处理时间；未处理为空字符串。", maxLength: 40 },
        by: { type: "object", description: "#21 这条修改出自哪个角色、Agent 与模型（changes/NNN.yaml 条目的 by）；#21 之前的旧条目没有该键。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false },
        via: { type: "string", description: "#22 这条修改的来源：rewrite = 换模型重写（划线选段后用另一个模型重写整段、两版并排选中新版落成的修改）；#45 no_tools = 无工具模式（执行 Agent 拿不到写作台工具时，助手把修改写进回复里的 gongwen-changes 代码块，页面解析后经 change.adopt 落成）；经 propose_changes 工具提出的条目没有该键。", maxLength: 20, enum: ["rewrite", "no_tools"] },
        blocked_by: { type: "string", description: "#25 被润色自动校验拦截的原因（status=blocked 时）：number_changed 数字有变、name_changed 专名有变；其他条目省略。", enum: ["number_changed", "name_changed"] },
        block_reason: { type: "string", description: "#25 拦截说明（给人看：原文与修改后各是哪些数字或专名）；未拦截省略。", maxLength: 500 }
      },
      required: ["id", "para", "quote", "after", "reason", "basis", "status", "decided_at"],
      additionalProperties: false
    },
    changeRound: {
      type: "object",
      description: "一轮修改，对应 changes/NNN.yaml。",
      properties: {
        round: { type: "integer", description: "轮次，从 1 开始。", minimum: 1 },
        stage: { type: "string", description: "提出时的稿件阶段。", maxLength: 20 },
        by: { type: "string", description: "提出方，如 assistant；记录模型名时形如 assistant:<model>。", maxLength: 200 },
        base_hash: { type: "string", description: "提出时的正文哈希。", maxLength: 64 },
        created_at: { type: "string", description: "提出时间，ISO 8601（UTC）。", maxLength: 40 },
        items: { type: "array", description: "本轮修改条目。", maxItems: 100, items: { type: "object", description: "一条修改。", properties: {
          id: { type: "string", description: "轮内编号。", maxLength: 20 },
          para: { type: "integer", description: "段号，0 表示追加。", minimum: 0 },
          quote: { type: "string", description: "原文片段。", maxLength: 2e4 },
          after: { type: "string", description: "修改后文本。", maxLength: 1e5 },
          reason: { type: "string", description: "修改理由。", maxLength: 2e3 },
          basis: { type: "string", description: "依据。", maxLength: 500 },
          status: { type: "string", description: "条目状态。", enum: ["pending", "accepted", "rejected", "blocked", "stale"] },
          decided_at: { type: "string", description: "处理时间。", maxLength: 40 },
          by: { type: "object", description: "#21 这条修改出自哪个角色、Agent 与模型（changes/NNN.yaml 条目的 by）；#21 之前的旧条目没有该键。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false },
          via: { type: "string", description: "#22 这条修改的来源：rewrite = 换模型重写（划线选段后用另一个模型重写整段、两版并排选中新版落成的修改）；#45 no_tools = 无工具模式（执行 Agent 拿不到写作台工具时，助手把修改写进回复里的 gongwen-changes 代码块，页面解析后经 change.adopt 落成）；经 propose_changes 工具提出的条目没有该键。", maxLength: 20, enum: ["rewrite", "no_tools"] },
          blocked_by: { type: "string", description: "#25 被润色自动校验拦截的原因（status=blocked 时）：number_changed 数字有变、name_changed 专名有变；其他条目省略。", enum: ["number_changed", "name_changed"] },
          block_reason: { type: "string", description: "#25 拦截说明（给人看：原文与修改后各是哪些数字或专名）；未拦截省略。", maxLength: 500 }
        }, required: ["id", "para", "quote", "after", "reason", "basis", "status", "decided_at"], additionalProperties: false } }
      },
      required: ["round", "stage", "by", "base_hash", "created_at", "items"],
      additionalProperties: false
    },
    roundList: {
      type: "object",
      description: "修改轮次列表。",
      properties: {
        rounds: { type: "array", description: "按轮次升序。", maxItems: 500, items: { type: "object", description: "一轮修改。", properties: {
          round: { type: "integer", description: "轮次。", minimum: 1 },
          stage: { type: "string", description: "提出时阶段。", maxLength: 20 },
          by: { type: "string", description: "提出方。", maxLength: 200 },
          base_hash: { type: "string", description: "提出时正文哈希。", maxLength: 64 },
          created_at: { type: "string", description: "提出时间。", maxLength: 40 },
          items: { type: "array", description: "条目。", maxItems: 100, items: { type: "object", description: "一条修改。", properties: {
            id: { type: "string", description: "轮内编号。", maxLength: 20 },
            para: { type: "integer", description: "段号。", minimum: 0 },
            quote: { type: "string", description: "原文片段。", maxLength: 2e4 },
            after: { type: "string", description: "修改后文本。", maxLength: 1e5 },
            reason: { type: "string", description: "理由。", maxLength: 2e3 },
            basis: { type: "string", description: "依据。", maxLength: 500 },
            status: { type: "string", description: "状态。", enum: ["pending", "accepted", "rejected", "blocked", "stale"] },
            decided_at: { type: "string", description: "处理时间。", maxLength: 40 },
            by: { type: "object", description: "#21 这条修改出自哪个角色、Agent 与模型（changes/NNN.yaml 条目的 by）；#21 之前的旧条目没有该键。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false },
            via: { type: "string", description: "#22 这条修改的来源：rewrite = 换模型重写（划线选段后用另一个模型重写整段、两版并排选中新版落成的修改）；#45 no_tools = 无工具模式（执行 Agent 拿不到写作台工具时，助手把修改写进回复里的 gongwen-changes 代码块，页面解析后经 change.adopt 落成）；经 propose_changes 工具提出的条目没有该键。", maxLength: 20, enum: ["rewrite", "no_tools"] },
            blocked_by: { type: "string", description: "#25 被润色自动校验拦截的原因（status=blocked 时）：number_changed 数字有变、name_changed 专名有变；其他条目省略。", enum: ["number_changed", "name_changed"] },
            block_reason: { type: "string", description: "#25 拦截说明（给人看：原文与修改后各是哪些数字或专名）；未拦截省略。", maxLength: 500 }
          }, required: ["id", "para", "quote", "after", "reason", "basis", "status", "decided_at"], additionalProperties: false } }
        }, required: ["round", "stage", "by", "base_hash", "created_at", "items"], additionalProperties: false } }
      },
      required: ["rounds"],
      additionalProperties: false
    },
    docGetOutput: {
      type: "object",
      description: "单篇稿的完整视图。",
      properties: {
        meta: { type: "object", description: "meta.yaml 视图，字段同 docMeta。", properties: {}, additionalProperties: true, required: [] },
        body: { type: "string", description: "draft.md 全文。最多 600000 字符，与宿主 2MB JSON 上限对齐。", maxLength: 6e5 },
        body_hash: { type: "string", description: "正文 SHA-256。", maxLength: 64 },
        pending_changes: { type: "array", description: "仍含待处理条目的轮次，结构同 changeRound。", maxItems: 500, items: { type: "object", description: "一轮修改，字段同 changeRound。", properties: {}, additionalProperties: true, required: [] } }
      },
      required: ["meta", "body", "body_hash", "pending_changes"],
      additionalProperties: false
    },
    docSaveInput: {
      type: "object",
      description: "人在稿纸上直接编辑后的保存。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        body: { type: "string", description: "新正文全文。", maxLength: 6e5 },
        base_hash: { type: "string", description: "编辑开始时的正文哈希；与当前不符返回 conflict，不写入。", maxLength: 64 }
      },
      required: ["id", "body", "base_hash"],
      additionalProperties: false
    },
    docSaveOutput: {
      type: "object",
      description: "保存结果。",
      properties: {
        status: { type: "string", description: "saved 已保存并提交；unchanged 内容未变；conflict base_hash 不符未写入。", enum: ["saved", "unchanged", "conflict"] },
        body_hash: { type: "string", description: "保存后（或冲突时当前）的正文哈希。", maxLength: 64 },
        commit: { type: "string", description: "本次提交 SHA；未提交为空字符串。", maxLength: 64 },
        stage: { type: "string", description: "保存后的阶段；verify/polish 正文变动后回到 draft。", maxLength: 20 },
        stale_items: { type: "integer", description: "因正文变化而失效的待处理修改条数。", minimum: 0 }
      },
      required: ["status", "body_hash", "commit", "stage", "stale_items"],
      additionalProperties: false
    },
    docHistoryOutput: {
      type: "object",
      description: "稿件目录的 Git 提交历史，新的在前。",
      properties: {
        versions: { type: "array", description: "最多 200 条。", maxItems: 200, items: { type: "object", description: "一次提交。", properties: {
          commit: { type: "string", description: "提交 SHA。", maxLength: 64 },
          at: { type: "string", description: "提交时间，ISO 8601。", maxLength: 40 },
          note: { type: "string", description: "提交说明。", maxLength: 500 }
        }, required: ["commit", "at", "note"], additionalProperties: false } }
      },
      required: ["versions"],
      additionalProperties: false
    },
    docSetStageInput: {
      type: "object",
      description: "切换阶段。冻结请用 doc.freeze。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        to: { type: "string", description: "目标阶段。", enum: ["draft", "verify", "polish"] }
      },
      required: ["id", "to"],
      additionalProperties: false
    },
    docMetaOutput: {
      type: "object",
      description: "操作后的 meta 视图。",
      properties: {
        meta: { type: "object", description: "meta.yaml 视图，字段同 docMeta。", properties: {}, additionalProperties: true, required: [] },
        commit: { type: "string", description: "本次提交 SHA；未提交为空字符串。", maxLength: 64 }
      },
      required: ["meta", "commit"],
      additionalProperties: false
    },
    docForkInput: {
      type: "object",
      description: "以一篇已定稿（frozen/archived）的稿为底另起新稿；底稿只读不动。",
      properties: {
        id: { type: "string", description: "底稿 ID，必须已定稿；未定稿返回 not_frozen。", minLength: 1, maxLength: 120 },
        title: { type: "string", description: "新稿标题；省略或空白时取「底稿标题（新稿）」。", maxLength: 200 }
      },
      required: ["id"],
      additionalProperties: false
    },
    docRenameInput: {
      type: "object",
      description: "#28 改标题：只改 meta.yaml 的 title，稿件 ID 与目录名不变。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        title: { type: "string", description: "新标题；去首尾空白、连续空白并成一个空格后不能为空（空白返回 invalid_input），超过 200 字截断。", maxLength: 400 }
      },
      required: ["id", "title"],
      additionalProperties: false
    },
    docDeleteOutput: {
      type: "object",
      description: "#54 删除稿件结果：该稿目录已从稿件仓库删除并提交。没有回收站，恢复靠 Git 历史（git checkout <commit>^ -- docs/YYYY/MM/<id>）。",
      properties: {
        ok: { type: "boolean", description: "恒为 true（失败走错误码，不返回 ok=false）。", enum: [true] },
        id: { type: "string", description: "被删稿件的 ID。", maxLength: 120 },
        title: { type: "string", description: "被删稿件删除时的标题（页面提示「已删除《标题》」用）。", maxLength: 200 },
        commit: { type: "string", description: "「删除稿件：<标题>」提交的 Git SHA；稿件目录里没有任何已跟踪文件时为空字符串（只删了未跟踪的残留）。", maxLength: 64 }
      },
      required: ["ok", "id", "title", "commit"],
      additionalProperties: false
    },
    docRenameOutput: {
      type: "object",
      description: "#28 改标题结果。与原标题相同时不写文件、不提交。",
      properties: {
        status: { type: "string", description: "renamed＝已改并提交；unchanged＝与原标题相同，未提交。", enum: ["renamed", "unchanged"] },
        meta: { type: "object", description: "改后的 meta.yaml 视图，字段同 docMeta。", properties: {}, additionalProperties: true, required: [] },
        commit: { type: "string", description: "「改标题：旧 → 新」提交的 Git SHA；unchanged 时为空字符串。", maxLength: 64 }
      },
      required: ["status", "meta", "commit"],
      additionalProperties: false
    },
    docForkOutput: {
      type: "object",
      description: "另起新稿结果。新稿阶段 draft、无会话、无修改轮次，正文与底稿冻结正文逐字相同。",
      properties: {
        id: { type: "string", description: "新稿 ID。", maxLength: 120 },
        commit: { type: "string", description: "建新稿提交的 Git SHA。", maxLength: 64 },
        from: { type: "string", description: "底稿 ID。", maxLength: 120 },
        from_commit: { type: "string", description: "底稿冻结提交 SHA；底稿无记录时为空字符串。", maxLength: 64 }
      },
      required: ["id", "commit", "from", "from_commit"],
      additionalProperties: false
    },
    docAttachInput: {
      type: "object",
      description: "对话附件回退（#11）：宿主上传失败时把附件存进该稿 origin/，不改 draft.md；已定稿的稿拒绝（frozen）。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        name: { type: "string", description: "原文件名，含扩展名；只取最后一段，文件名主体按稿件 ID 同一规则清洗，扩展名转小写。", minLength: 1, maxLength: 200 },
        media_base64: { type: "string", description: "文件内容 base64；原件上限 1,400,000 字节（超出返回 too_large），以免 RPC JSON 超过宿主 2,000,000 字节上限。", minLength: 1, maxLength: 19e5 }
      },
      required: ["id", "name", "media_base64"],
      additionalProperties: false
    },
    docAttachOutput: {
      type: "object",
      description: "附件存档结果：文件已写入该稿 origin/，并做了一次只含该稿目录的提交；办公文档另附转换出的 Markdown。",
      properties: {
        path: { type: "string", description: "相对稿件目录的路径，形如 origin/<文件名>；重名时文件名加 -2、-3…。", maxLength: 300 },
        commit: { type: "string", description: "这次提交的 Git SHA。", maxLength: 64 },
        markdown: { type: "string", description: "办公文档（docx/doc/pdf/xlsx/pptx/rtf/odt）转出的 Markdown（#58 起 docx/xlsx/pptx/odt/rtf 内置解析，pdf/doc 用本机工具），相对稿件目录，形如 origin/<文件名>.md，与原件同一次提交；非办公文档或转换失败时省略。", maxLength: 310 },
        convert_error: { type: "string", description: "办公文档转换失败（内置解析失败、本机没有可用工具、外部工具报错 / 超时或结果为空）的原因；原件仍已存入并提交。转换成功或无需转换时省略。", maxLength: 500 }
      },
      required: ["path", "commit"],
      additionalProperties: false
    },
    changeListInput: {
      type: "object",
      description: "列出修改。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        round: { type: "integer", description: "只取该轮；省略取全部。", minimum: 1 }
      },
      required: ["id"],
      additionalProperties: false
    },
    changeDecideInput: {
      type: "object",
      description: "逐条接受或拒绝修改。接受即写入 draft.md 并提交。",
      properties: {
        id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 },
        round: { type: "integer", description: "轮次。", minimum: 1 },
        item_ids: { type: "array", description: "要处理的条目编号，1–100 条。", maxItems: 100, items: { type: "string", description: "条目编号。", maxLength: 20 } },
        decision: { type: "string", description: "accept 接受、reject 拒绝。", enum: ["accept", "reject"] }
      },
      required: ["id", "round", "item_ids", "decision"],
      additionalProperties: false
    },
    changeDecideOutput: {
      type: "object",
      description: "处理结果。",
      properties: {
        body: { type: "string", description: "处理后的正文全文。", maxLength: 6e5 },
        body_hash: { type: "string", description: "处理后的正文哈希。", maxLength: 64 },
        commit: { type: "string", description: "本次提交 SHA；只有拒绝且无写入时也会提交修改记录。", maxLength: 64 },
        items: { type: "array", description: "被处理条目的最新状态，结构同 changeItem。", maxItems: 100, items: { type: "object", description: "一条修改，字段同 changeItem。", properties: {}, additionalProperties: true, required: [] } }
      },
      required: ["body", "body_hash", "commit", "items"],
      additionalProperties: false
    },
    chatPrepareInput: { type: "object", description: "为一篇稿准备对话。", properties: { id: { type: "string", description: "稿件 ID，即文稿目录名。", minLength: 1, maxLength: 120 }, agent: { type: "string", description: "#15 本次由谁执行：hermes=Hermes（省略时即此值；#55 起唯一执行者）、dsh=DeepSeek Harness（DSH_TOOLS_VERIFIED=false 时页面不会传）。#55 卸载内置 Ekko：不再接受 ekko。", enum: ["hermes", "dsh"] }, by: { type: "object", description: "#21 本轮实际使用的角色与模型（页面在发送前、改用备用模型重试前各报一次）；之后 propose_changes 提出的修改按它记 by。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false }, context_off: { type: "array", description: "#23 「引用内容」里本次临时取消的块 ID；只作用于这一次运行，不写文件。", maxItems: 40, items: { type: "string", description: "块 ID。", maxLength: 300 } }, query: { type: "string", description: "#24 本轮修改要求（用户输入），与标题、项目、起稿要求一起作检索词；省略只用稿件信息。", maxLength: 2e3 }, skip_materials: { type: "boolean", description: "#24 备用模型重试时为 true：只更新本轮 by，沿用第一次拼好的指令，不重新检索、不写来源清单。省略为 false。" }, reset_session: { type: "boolean", description: "#45 页面认定这个执行 Agent 在本稿的工具 / 无工具模式翻转了（无标记→有标记、标记被清、标记过期后的第一次工具模式轮，或用户点了「重开会话并重发本轮」）时为 true：解绑该 Agent 在本稿的现有会话并新建（提交说明「模式切换重开会话」），被换掉的会话 ID 回在 replaced_session_id。原因：Hermes 续接会话只认第一轮的运行指令，旧会话里是另一种模式的系统提示。内置 Ekko 下忽略。省略为 false。" }, no_tools: { type: "boolean", description: "#45 无工具模式：页面已认定这个执行 Agent 在本稿拿不到写作台工具（上一轮没调过任何写作台工具且回复是兜底话术）时为 true——运行指令里带上带段号的正文（与读稿工具同一口径），规则改为「修改写进回复里的 gongwen-changes 代码块」，不再要求先调读稿工具；输出多回 body_hash。省略为 false，指令与 #45 之前逐字相同。" } }, required: ["id"], additionalProperties: false },
    chatPrepareOutput: { type: "object", description: "对话准备结果。前端据此用 ctx.host.sessions.connect 建流式连接并 run。", properties: { session_id: { type: "string", description: "该 Agent 在本稿的宿主会话 ID，首次调用时新建；同时成为本稿当前绑定的会话。", maxLength: 200 }, agent: { type: "string", description: "#15 本次会话所属的执行 Agent，同输入（省略时为 hermes）。", enum: ["hermes", "dsh"] }, instructions: { type: "string", description: "本次运行的指令：§7.4 上下文包（角色指令与运行规则、文体骨架、硬规则、文风参数、范文节选、检索工具说明）拼接而成。", maxLength: 2e4 }, created: { type: "boolean", description: "本次是否新建了会话（含原绑定会话已被删除、自愈重建）。为 true 时页面应改用本次 session_id。" }, archived: { type: "boolean", description: "绑定会话此刻是否已在宿主归档（#14：写作台会话不出现在 Studio 会话列表）。归档失败只记日志并返回 false，不影响对话。" }, replaced_session_id: { type: "string", description: "所选 Agent 的原会话在宿主已不存在（sessions.get 返回 404）、或 #45 reset_session 要求重开时，被替换掉的旧会话 ID；未发生替换时省略。", maxLength: 200 }, role: { type: "object", description: "#21 本稿当前阶段对应角色的生效值（全局 → 本稿，不含仅本次）。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false }, context_items: { type: "array", description: "#23 本次运行的上下文包（instructions 由其中 enabled 的块按顺序拼成）。", maxItems: 40, items: { type: "object", description: "上下文包的一块（§7.4）。", properties: { id: { type: "string", description: "块 ID：role / skeleton / rules / style / sample:<预设>/<路径> / lexicon / materials:<数据源 ID>（未检索时为 materials）/ tools。", maxLength: 300 }, kind: { type: "string", description: "类型。", maxLength: 20, enum: ["role", "skeleton", "rules", "style", "sample", "lexicon", "materials", "tools"] }, label: { type: "string", description: "类型中文名。", maxLength: 20 }, source: { type: "string", description: "来源文件。", maxLength: 300 }, chars: { type: "integer", description: "字数。", minimum: 0 }, preview: { type: "string", description: "前 300 字预览。", maxLength: 300 }, enabled: { type: "boolean", description: "本次是否带入运行指令。" }, locked: { type: "boolean", description: "不可取消（角色指令与运行规则）。" }, placeholder: { type: "boolean", description: "占位：本期未接入或本次未检索（口径条目第 6 期；核实等阶段不检索资料），内容为空。" }, note: { type: "string", description: "说明：挑选理由、截短、占位原因。", maxLength: 300 }, text: { type: "string", description: "这一块的全文（拼进运行指令的就是它）。", maxLength: 2e4 }, status: { type: "string", description: "资料块（kind=materials）：ok 已命中、empty 没有命中、unavailable 不可用（原因在 note 与 text 里）。", enum: ["ok", "empty", "unavailable"] }, entries: { type: "array", description: "资料块：本次带入的每条命中（截断后剩下的）。", maxItems: 40, items: { type: "object", description: "#24 资料块里的一条命中（每条都带来源类型与出处）。", properties: { type: { type: "string", description: "来源类型：doc 本稿资料、local 本地文件库、zzk MCP 知识库（含 wiki 与 #59 通用 MCP；键名沿用历史的 zzk）、http HTTP 知识库（#59）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题：MCP / HTTP 知识库为文档标题或 wiki 页面名；本地与本稿资料省略。", maxLength: 300 }, path: { type: "string", description: "路径：本地文件库为文件路径（家目录写作 ~）；本稿资料为相对稿件目录的 origin/… 或 assets/…；MCP 知识库省略。", maxLength: 1e3 }, locator: { type: "string", description: "定位：本地与本稿资料「第 n 行（第 k 段）」；MCP 知识库「第 n 块」；wiki「wiki:<slug>」。", maxLength: 200 }, quote: { type: "string", description: "命中处节选（最多 300 字）。", maxLength: 300 }, mode: { type: "string", description: "检索方式：fts（FTS5 trigram）、like（两字词）、fts+like、grep（本稿逐行）、hybrid/semantic/keyword（MCP 知识库）、wiki、mcp（#59 通用 MCP 工具）、dify/ragflow/fastgpt/custom（#59 HTTP 知识库）。", maxLength: 40 }, heading: { type: "string", description: "本地文件里命中段所在的最近一级标题；没有省略。", maxLength: 120 }, source_id: { type: "string", description: "来自哪个数据源（sources.yaml 的 id）。", maxLength: 40 } }, required: ["type", "locator", "quote", "mode"], additionalProperties: false } } }, required: ["id", "kind", "label", "source", "chars", "preview", "enabled", "text"], additionalProperties: false } }, preset: { type: "object", description: "本稿文体（继承解析后）。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 }, problems: { type: "array", description: "问题（文体已删除、继承成环等，已按空白拼装）。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 500 } } }, required: ["id", "name", "problems"], additionalProperties: false }, body_hash: { type: "string", description: "#45 no_tools 时随指令下发的那份正文的 SHA-256；页面落修改（change.adopt）时原样作 base_hash 带回，期间正文改过即 stale_base。工具模式省略。", maxLength: 64 }, no_tools_turn: { type: "string", description: "#45 no_tools 时的无工具说明与带段号正文（即运行指令的角色块，不含上下文包）。页面把它包在「【写作台无工具说明】…【/写作台无工具说明】」里放进这一轮用户消息的开头：真机查明 Hermes 续接会话时沿用第一轮存下的系统提示、不认之后各轮的 instructions。工具模式省略。", maxLength: 2e4 }, sources_recorded: { type: "object", description: "#24 来源清单：本次新写进本稿 sources.yaml 的条数与提交；本稿 sources.yaml 无法解析（或不是列表）时 added=0、commit 为空并带 problem，文件不动、不提交。没有新增也没有问题时省略。", properties: { added: { type: "integer", description: "新增条数。", minimum: 0 }, commit: { type: "string", description: "提交 SHA。", maxLength: 64 }, problem: { type: "string", description: "本次没能记录来源的原因（如「本稿 sources.yaml 无法解析，本次未记录来源」）；正常时省略。", maxLength: 300 } }, required: ["added", "commit"], additionalProperties: false } }, required: ["session_id", "agent", "instructions", "created", "archived"], additionalProperties: false },
    importFileInput: {
      type: "object",
      description: "导入 Word/PDF 等原件：后端存 origin/ 并在后台转 Markdown（#58 起 .docx/.xlsx/.pptx/.odt/.rtf/.csv/.md/.txt 内置转换，.pdf/.doc 用本机可用工具），立即返回任务号。",
      properties: {
        title: { type: "string", description: "稿件标题；省略取文件名。", maxLength: 200 },
        preset: { type: "string", description: "文体预设 ID。", minLength: 1, maxLength: 60 },
        name: { type: "string", description: "原件文件名，含扩展名。", minLength: 1, maxLength: 200 },
        data_base64: { type: "string", description: "原件内容 base64；上限约 1.4MB 原件。", maxLength: 19e5 }
      },
      required: ["preset", "name", "data_base64"],
      additionalProperties: false
    },
    taskRef: {
      type: "object",
      description: "后台任务号。",
      properties: { task: { type: "string", description: "任务号。", minLength: 1, maxLength: 64 } },
      required: ["task"],
      additionalProperties: false
    },
    taskState: { type: "object", description: "后台任务状态（导入、出件、范文入库）。进程内保存，宿主重载后丢失。", properties: { task: { type: "string", description: "任务号。", maxLength: 64 }, state: { type: "string", description: "running 进行中、done 完成、failed 失败、unknown 不存在。", enum: ["running", "done", "failed", "unknown"] }, doc_id: { type: "string", description: "导入：完成后产生的稿件 ID，未完成为空字符串；出件：所出稿件 ID。", maxLength: 120 }, error: { type: "string", description: "失败原因；无错误为空字符串。", maxLength: 2e3 }, kind: { type: "string", description: "#20 任务类型：export 出件；#23 samples 范文入库；#24 reindex 重建本地索引；#25 check 自动校验；导入任务省略（旧前端照旧只看 state/doc_id）。", enum: ["import", "export", "samples", "reindex", "check"] }, export: { type: "object", description: "#20 出件任务完成（state=done）后的出件结果；其他情况省略。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, name: { type: "string", description: "出件文件名，<清洗后的标题>.docx；export.download 用它取件。", maxLength: 80 }, file: { type: "string", description: "相对稿件目录的路径，形如 out/<标题>.docx。", maxLength: 100 }, path: { type: "string", description: "出件文件绝对路径；超出下载上限时让用户到此取件。", maxLength: 1e3 }, bytes: { type: "integer", description: "文件字节数。", minimum: 0 }, sha256: { type: "string", description: ".docx 的 SHA-256；同稿同版式逐字节一致。", maxLength: 64 }, notes: { type: "string", description: "写作说明相对路径，固定 out/写作说明.md。", maxLength: 100 }, check: { type: "string", description: "校验结果 JSON 相对路径，固定 out/校验.json。", maxLength: 100 }, preset: { type: "string", description: "实际使用的版式文体（layout.yaml overrides 的键）；全局版式为空字符串。", maxLength: 60 }, stage: { type: "string", description: "出件时的稿件阶段。", maxLength: 20 }, draft: { type: "boolean", description: "true 表示稿件尚未定稿，这份是过程稿；frozen/archived 为 false。" }, commit: { type: "string", description: "本次提交 SHA；产物与上次逐字节相同、无需提交时为空字符串。", maxLength: 64 }, downloadable: { type: "boolean", description: "文件不超过 1,300,000 字节、可经 export.download 在浏览器下载时为 true；否则只落盘 out/。" }, verify: { type: "object", description: "verify_docx.py 对生成 .docx 的 XML 逐项校验汇总（纸张、页边距、字体、字号、行距、页码域、段落数、逐字保真、数字串）。", properties: { ok: { type: "boolean", description: "没有 FAIL 即 true；WARN（如本机缺字体）不影响。" }, total: { type: "integer", description: "检查项总数。", minimum: 0 }, pass: { type: "integer", description: "PASS 项数。", minimum: 0 }, warn: { type: "integer", description: "WARN 项数。", minimum: 0 }, fail: { type: "integer", description: "FAIL 项数。", minimum: 0 }, failed_items: { type: "array", description: "FAIL 项，最多 20 条。", maxItems: 20, items: { type: "object", description: "一项校验。", properties: { item: { type: "string", description: "检查项。", maxLength: 200 }, expect: { type: "string", description: "期望值。", maxLength: 300 }, actual: { type: "string", description: "实际值。", maxLength: 300 } }, required: ["item", "expect", "actual"], additionalProperties: false } }, warn_items: { type: "array", description: "WARN 项，最多 20 条。", maxItems: 20, items: { type: "object", description: "一项告警。", properties: { item: { type: "string", description: "检查项。", maxLength: 200 }, expect: { type: "string", description: "期望值。", maxLength: 300 }, actual: { type: "string", description: "实际值。", maxLength: 300 } }, required: ["item", "expect", "actual"], additionalProperties: false } }, chars: { type: "object", description: "去空白后的字符数对比：原稿与 Word；脚本没给时省略。", properties: { md: { type: "integer", description: "原稿字符数。", minimum: 0 }, docx: { type: "integer", description: "Word 字符数。", minimum: 0 } }, required: ["md", "docx"], additionalProperties: false } }, required: ["ok", "total", "pass", "warn", "fail", "failed_items", "warn_items"], additionalProperties: false }, warnings: { type: "array", description: "排版脚本的提示（【字体告警】【提示】等），最多 20 条。", maxItems: 20, items: { type: "string", description: "一条提示。", maxLength: 300 } } }, required: ["doc_id", "name", "file", "path", "bytes", "sha256", "notes", "check", "preset", "stage", "draft", "commit", "downloadable", "verify", "warnings"], additionalProperties: false }, samples: { type: "object", description: "#23 范文入库任务结束后的结果（全部失败时也给，errors 写原因）；其他任务省略。", properties: { preset_id: { type: "string", description: "预设 ID。", maxLength: 40 }, commit: { type: "string", description: "提交 SHA；一篇都没入库为空。", maxLength: 64 }, added: { type: "array", description: "入库的范文。", maxItems: 5, items: { type: "object", description: "一篇。", properties: { name: { type: "string", description: "原文件名。", maxLength: 200 }, path: { type: "string", description: "Markdown 路径（相对预设目录）。", maxLength: 200 }, origin: { type: "string", description: "原件路径；文本类为空。", maxLength: 200 }, stats: { type: "object", description: "一篇范文的程序统计（不调模型，口径见 docs/CONTRACTS.md「范文统计」）。", properties: { chars: { type: "integer", description: "正文可见字符数（去 Markdown 标记与空白）。", minimum: 0 }, paragraphs: { type: "integer", description: "非标题、非表格的文字块数。", minimum: 0 }, sentences: { type: "integer", description: "句数（按 。！？；!?; 与换行切）。", minimum: 0 }, sentence_len: { type: "number", description: "平均句长（字），1 位小数。", minimum: 0 }, headings: { type: "object", description: "各级标题数。", properties: { h1: { type: "integer", description: "一级标题数。", minimum: 0 }, h2: { type: "integer", description: "二级标题数。", minimum: 0 }, h3: { type: "integer", description: "三级标题数。", minimum: 0 }, h4: { type: "integer", description: "四到六级标题数。", minimum: 0 } }, required: ["h1", "h2", "h3", "h4"], additionalProperties: false }, outline: { type: "object", description: "公文序号标题数（Word 转出的范文多半没有 # 标记）：50 字以内整行。", properties: { l1: { type: "integer", description: "「一、」级行数。", minimum: 0 }, l2: { type: "integer", description: "「（一）」级行数。", minimum: 0 } }, required: ["l1", "l2"], additionalProperties: false }, table: { type: "boolean", description: "是否含表格。" }, tables: { type: "integer", description: "表格块数。", minimum: 0 }, list: { type: "boolean", description: "是否含列表（- / 1.）。" }, bullets: { type: "integer", description: "无序列表行数。", minimum: 0 }, ordered: { type: "integer", description: "有序列表行数。", minimum: 0 }, numbers: { type: "object", description: "数字写法。", properties: { arabic: { type: "integer", description: "阿拉伯数字出现次数（正文与标题，不含表格）。", minimum: 0 }, chinese: { type: "integer", description: "汉字数字（后接量词/单位）出现次数。", minimum: 0 }, style: { type: "string", description: "arabic | chinese | mixed | none。", maxLength: 10, enum: ["arabic", "chinese", "mixed", "none"] } }, required: ["arabic", "chinese", "style"], additionalProperties: false }, openers: { type: "array", description: "常用起句：句首 2–4 字出现 ≥2 次的，最多 8 个。", maxItems: 8, items: { type: "object", description: "一个起句前缀。", properties: { text: { type: "string", description: "前缀。", maxLength: 10 }, count: { type: "integer", description: "次数。", minimum: 1 } }, required: ["text", "count"], additionalProperties: false } } }, required: ["chars", "paragraphs", "sentences", "sentence_len", "headings", "outline", "table", "tables", "list", "bullets", "ordered", "numbers", "openers"], additionalProperties: false } }, required: ["name", "path", "origin", "stats"], additionalProperties: false } }, errors: { type: "array", description: "没入库的文件与原因。", maxItems: 5, items: { type: "object", description: "一个。", properties: { name: { type: "string", description: "原文件名。", maxLength: 200 }, error: { type: "string", description: "原因。", maxLength: 500 } }, required: ["name", "error"], additionalProperties: false } } }, required: ["preset_id", "commit", "added", "errors"], additionalProperties: false }, progress: { type: "object", description: "#24 重建索引进度。", properties: { done: { type: "integer", description: "已处理文件数。", minimum: 0 }, total: { type: "integer", description: "文件总数（遍历完才知道，之前为 0）。", minimum: 0 } }, required: ["done", "total"], additionalProperties: false }, reindex: { type: "object", description: "#24 重建索引任务完成（state=done）后的结果；其他情况省略。", properties: { source_id: { type: "string", description: "数据源 ID。", maxLength: 40 }, total: { type: "integer", description: "这次遍历到的文件数。", minimum: 0 }, indexed: { type: "integer", description: "新建或更新的文件数。", minimum: 0 }, skipped: { type: "integer", description: "修改时间与大小未变而跳过的文件数。", minimum: 0 }, removed: { type: "integer", description: "库里有、这次没遍历到而删掉的文件数。", minimum: 0 }, too_large: { type: "integer", description: "超过大小上限未建索引的文件数（.md 为 4MB，#59 起办公文档原件为 20MB）。", minimum: 0 }, failed: { type: "integer", description: "读不出或抽取失败而跳过的文件数（#59：损坏、加密、缺 PDF/DOC 工具等，不中断整次重建）。", minimum: 0 }, missing: { type: "array", description: "不存在的根目录（中文原因）。", maxItems: 10, items: { type: "string", description: "一条。", maxLength: 600 } }, files: { type: "integer", description: "建完后库里的文件数。", minimum: 0 }, segs: { type: "integer", description: "建完后库里的段数。", minimum: 0 }, built_at: { type: "string", description: "完成时间（ISO 8601）。", maxLength: 40 }, ms: { type: "integer", description: "用时（毫秒）。", minimum: 0 }, failures: { type: "array", description: "#59 失败明细（最多 20 条）：「相对路径：中文原因」。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 600 } } }, required: ["source_id", "total", "indexed", "skipped", "removed", "too_large", "failed", "missing", "files", "segs", "built_at", "ms"], additionalProperties: false }, check: { type: "object", description: "#25 自动校验任务完成（state=done）后的结果；其他任务省略。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, body_hash: { type: "string", description: "校验时的正文 SHA-256。", maxLength: 64 }, checked_at: { type: "string", description: "校验时间（ISO 8601）。", maxLength: 40 }, passed: { type: "boolean", description: "没有 error 级问题。" }, counts: { type: "object", description: "各级条数。", properties: { error: { type: "integer", description: "错误。", minimum: 0 }, warn: { type: "integer", description: "警告。", minimum: 0 }, info: { type: "integer", description: "提示。", minimum: 0 } }, required: ["error", "warn", "info"], additionalProperties: false }, numbers: { type: "array", description: "数字一致性（正文对台账与来源）。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, names: { type: "array", description: "专名口径一致。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, style: { type: "array", description: "文体规则（check: program）。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, skipped: { type: "array", description: "check: program 但程序认不出的规则（写明原因，不静默）。", maxItems: 80, items: { type: "object", description: "一条。", properties: { rule_id: { type: "string", description: "规则编号。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 200 }, reason: { type: "string", description: "原因。", maxLength: 400 } }, required: ["rule_id", "text", "reason"], additionalProperties: false } }, ledger_file: { type: "string", description: "用到的台账文件（相对仓库根）。", maxLength: 200 }, problems: { type: "array", description: "台账、口径库读不出等问题；没有为空数组。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 300 } }, gate_written: { type: "boolean", description: "是否写了校验闸门（冻结稿不写）。" }, commit: { type: "string", description: "本次提交 SHA；没写为空字符串。", maxLength: 64 } }, required: ["doc_id", "body_hash", "checked_at", "passed", "counts", "numbers", "names", "style", "skipped", "ledger_file", "problems", "gate_written", "commit"], additionalProperties: false } }, required: ["task", "state", "doc_id", "error"], additionalProperties: false },
    exportDocxInput: { type: "object", description: "#20 出件：把这篇稿按 layout.yaml 出成 Word。未定稿也允许（结果标为过程稿）。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 }, preset: { type: "string", description: "版式文体，取 layout.yaml overrides 的键；省略时用稿件 preset（登记过才生效），否则用全局版式。未登记的值返回 invalid_input。", minLength: 1, maxLength: 60 } }, required: ["id"], additionalProperties: false },
    exportStartOutput: { type: "object", description: "出件已在后台开始。", properties: { task: { type: "string", description: "任务号；用 task.get 轮询，或等 task.done（kind=export）。", maxLength: 64 }, stage: { type: "string", description: "出件时的稿件阶段。", maxLength: 20 }, draft: { type: "boolean", description: "true 表示尚未定稿，导出的是过程稿。" } }, required: ["task", "stage", "draft"], additionalProperties: false },
    exportResult: { type: "object", description: "#20 出件结果：.docx、校验 JSON 与写作说明都已写入稿件 out/，并做了一次只含 out/ 的提交（内容未变时不提交）。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, name: { type: "string", description: "出件文件名，<清洗后的标题>.docx；export.download 用它取件。", maxLength: 80 }, file: { type: "string", description: "相对稿件目录的路径，形如 out/<标题>.docx。", maxLength: 100 }, path: { type: "string", description: "出件文件绝对路径；超出下载上限时让用户到此取件。", maxLength: 1e3 }, bytes: { type: "integer", description: "文件字节数。", minimum: 0 }, sha256: { type: "string", description: ".docx 的 SHA-256；同稿同版式逐字节一致。", maxLength: 64 }, notes: { type: "string", description: "写作说明相对路径，固定 out/写作说明.md。", maxLength: 100 }, check: { type: "string", description: "校验结果 JSON 相对路径，固定 out/校验.json。", maxLength: 100 }, preset: { type: "string", description: "实际使用的版式文体（layout.yaml overrides 的键）；全局版式为空字符串。", maxLength: 60 }, stage: { type: "string", description: "出件时的稿件阶段。", maxLength: 20 }, draft: { type: "boolean", description: "true 表示稿件尚未定稿，这份是过程稿；frozen/archived 为 false。" }, commit: { type: "string", description: "本次提交 SHA；产物与上次逐字节相同、无需提交时为空字符串。", maxLength: 64 }, downloadable: { type: "boolean", description: "文件不超过 1,300,000 字节、可经 export.download 在浏览器下载时为 true；否则只落盘 out/。" }, verify: { type: "object", description: "verify_docx.py 对生成 .docx 的 XML 逐项校验汇总（纸张、页边距、字体、字号、行距、页码域、段落数、逐字保真、数字串）。", properties: { ok: { type: "boolean", description: "没有 FAIL 即 true；WARN（如本机缺字体）不影响。" }, total: { type: "integer", description: "检查项总数。", minimum: 0 }, pass: { type: "integer", description: "PASS 项数。", minimum: 0 }, warn: { type: "integer", description: "WARN 项数。", minimum: 0 }, fail: { type: "integer", description: "FAIL 项数。", minimum: 0 }, failed_items: { type: "array", description: "FAIL 项，最多 20 条。", maxItems: 20, items: { type: "object", description: "一项校验。", properties: { item: { type: "string", description: "检查项。", maxLength: 200 }, expect: { type: "string", description: "期望值。", maxLength: 300 }, actual: { type: "string", description: "实际值。", maxLength: 300 } }, required: ["item", "expect", "actual"], additionalProperties: false } }, warn_items: { type: "array", description: "WARN 项，最多 20 条。", maxItems: 20, items: { type: "object", description: "一项告警。", properties: { item: { type: "string", description: "检查项。", maxLength: 200 }, expect: { type: "string", description: "期望值。", maxLength: 300 }, actual: { type: "string", description: "实际值。", maxLength: 300 } }, required: ["item", "expect", "actual"], additionalProperties: false } }, chars: { type: "object", description: "去空白后的字符数对比：原稿与 Word；脚本没给时省略。", properties: { md: { type: "integer", description: "原稿字符数。", minimum: 0 }, docx: { type: "integer", description: "Word 字符数。", minimum: 0 } }, required: ["md", "docx"], additionalProperties: false } }, required: ["ok", "total", "pass", "warn", "fail", "failed_items", "warn_items"], additionalProperties: false }, warnings: { type: "array", description: "排版脚本的提示（【字体告警】【提示】等），最多 20 条。", maxItems: 20, items: { type: "string", description: "一条提示。", maxLength: 300 } } }, required: ["doc_id", "name", "file", "path", "bytes", "sha256", "notes", "check", "preset", "stage", "draft", "commit", "downloadable", "verify", "warnings"], additionalProperties: false },
    exportNotesOutput: { type: "object", description: "#20 写作说明已写入 out/写作说明.md 并提交（内容未变时不提交）。", properties: { path: { type: "string", description: "相对稿件目录的路径，固定 out/写作说明.md。", maxLength: 100 }, commit: { type: "string", description: "本次提交 SHA；未变化为空字符串。", maxLength: 64 }, markdown: { type: "string", description: "写作说明全文（最多 200000 字符）。", maxLength: 2e5 } }, required: ["path", "commit", "markdown"], additionalProperties: false },
    assetAddInput: { type: "object", description: "正文配图：把一张图片存进该稿 assets/，不改 draft.md；已定稿的稿拒绝（frozen）。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 }, name: { type: "string", description: "原文件名，含扩展名；只取最后一段，主体按稿件 ID 同一规则清洗，扩展名以文件头的真实格式为准。", minLength: 1, maxLength: 200 }, media_base64: { type: "string", description: "图片内容 base64（PNG / JPG / GIF / BMP，按文件头判定，其他返回 invalid_input）；原件上限 1,400,000 字节（超出返回 too_large）。", minLength: 1, maxLength: 19e5 } }, required: ["id", "name", "media_base64"], additionalProperties: false },
    assetAddOutput: { type: "object", description: "图片已在该稿 assets/ 下。", properties: { path: { type: "string", description: "相对稿件目录的路径，形如 assets/<文件名>；正文里写 ![说明](这个路径)。同名不同内容时文件名加 -2、-3…。", maxLength: 300 }, bytes: { type: "integer", description: "字节数。", minimum: 0 }, reused: { type: "boolean", description: "同名且内容相同的图片已在 assets/ 里：直接复用，没有新写文件、没有提交。" }, commit: { type: "string", description: "这次提交的 Git SHA；reused 时为空字符串。", maxLength: 64 } }, required: ["path", "bytes", "reused", "commit"], additionalProperties: false },
    assetListInput: { type: "object", description: "列出该稿 assets/ 下能进正文的图片。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 } }, required: ["id"], additionalProperties: false },
    assetListOutput: { type: "object", description: "图片清单，按文件名排序。", properties: { assets: { type: "array", description: "图片条目。", maxItems: 500, items: { type: "object", description: "一张图片。", properties: { path: { type: "string", description: "相对稿件目录的路径 assets/<文件名>。", maxLength: 300 }, bytes: { type: "integer", description: "字节数。", minimum: 0 } }, required: ["path", "bytes"], additionalProperties: false } } }, required: ["assets"], additionalProperties: false },
    assetGetInput: { type: "object", description: "读回该稿 assets/ 下一张图片，供稿纸显示。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 }, path: { type: "string", description: "相对稿件目录的路径，只能是 assets/<文件名>（PNG / JPG / GIF / BMP），不含 ..。", minLength: 8, maxLength: 300 } }, required: ["id", "path"], additionalProperties: false },
    assetGetOutput: { type: "object", description: "图片内容。超过 1,400,000 字节时不返回内容，报 too_large（导出 Word 不受影响）。", properties: { path: { type: "string", description: "同输入。", maxLength: 300 }, bytes: { type: "integer", description: "字节数。", minimum: 0 }, media_type: { type: "string", description: "image/png、image/jpeg、image/gif 或 image/bmp。", maxLength: 20 }, data_base64: { type: "string", description: "图片内容 base64。", maxLength: 19e5 } }, required: ["path", "bytes", "media_type", "data_base64"], additionalProperties: false },
    exportDownloadInput: { type: "object", description: "#20 取回 out/ 下一份已出件的 .docx，供浏览器下载。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 }, name: { type: "string", description: "出件文件名（export 结果的 name），只能是 out/ 下的 .docx 文件名，不含路径。", minLength: 6, maxLength: 80 } }, required: ["id", "name"], additionalProperties: false },
    exportDownloadOutput: { type: "object", description: "文件内容。超过 1,300,000 字节时不返回内容，改报 too_large 并给出目录路径。", properties: { name: { type: "string", description: "文件名。", maxLength: 80 }, bytes: { type: "integer", description: "字节数。", minimum: 0 }, data_base64: { type: "string", description: "文件内容 base64。", maxLength: 18e5 } }, required: ["name", "bytes", "data_base64"], additionalProperties: false },
    runBy: { type: "object", description: "#21 本轮实际使用的角色与模型（页面在发送前、改用备用模型重试前各报一次）；之后 propose_changes 提出的修改按它记 by。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false },
    roleModelRef: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false },
    roleRow: { type: "object", description: "roles.yaml 里一个角色的完整配置（设置页「模型分工」一行）。", properties: { id: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名，只读。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：hermes、dsh。ekko 只为读 #55 之前的老配置保留：读到时按 hermes 运行并在 problems 里提示，roles.yaml 不改；保存时拒绝。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道：session 会话（流式、可调工具、有上下文）| oneshot 一次性（非流式、无工具、无上下文）。起草/核实/润色只能是 session。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限：read 只读 | propose 可提修改 | none 无工具。核实只能是 read；一次性角色只能是 none。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件，相对稿件仓库根，形如 roles/draft.md；会话角色的说明随运行指令发给助手。", maxLength: 200 } }, required: ["id", "label", "agent", "model", "channel", "permission", "fallback", "instructions"], additionalProperties: false },
    rolesOutput: { type: "object", description: "#21 roles.yaml 的七个角色（设置页「模型分工」）。", properties: { roles: { type: "array", description: "七个内置角色，顺序 draft/verify/polish/convert/extract/outline/utility。", maxItems: 7, items: { type: "object", description: "roles.yaml 里一个角色的完整配置（设置页「模型分工」一行）。", properties: { id: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名，只读。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：hermes、dsh。ekko 只为读 #55 之前的老配置保留：读到时按 hermes 运行并在 problems 里提示，roles.yaml 不改；保存时拒绝。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道：session 会话（流式、可调工具、有上下文）| oneshot 一次性（非流式、无工具、无上下文）。起草/核实/润色只能是 session。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限：read 只读 | propose 可提修改 | none 无工具。核实只能是 read；一次性角色只能是 none。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件，相对稿件仓库根，形如 roles/draft.md；会话角色的说明随运行指令发给助手。", maxLength: 200 } }, required: ["id", "label", "agent", "model", "channel", "permission", "fallback", "instructions"], additionalProperties: false } }, problems: { type: "array", description: "roles.yaml 里不合法、已按内置默认处理的项（中文说明）。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } }, path: { type: "string", description: "roles.yaml 绝对路径。", maxLength: 1e3 }, created: { type: "boolean", description: "本次是否因文件不存在而按内置默认新建（并已提交「初始化角色配置」）。" }, commit: { type: "string", description: "本次提交 SHA；没有提交为空字符串。", maxLength: 64 } }, required: ["roles", "problems", "path", "created", "commit"], additionalProperties: false },
    rolesSaveInput: { type: "object", description: "#21 设置页保存「模型分工」：七个角色的完整行。整批校验，有问题整批不写。", properties: { roles: { type: "array", description: "要写回的角色行，1–7 条。", maxItems: 7, items: { type: "object", description: "设置页保存的一行；label 可省略，instructions 省略时为 roles/<id>.md。", properties: { id: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名，只读。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：hermes、dsh。ekko 只为读 #55 之前的老配置保留：读到时按 hermes 运行并在 problems 里提示，roles.yaml 不改；保存时拒绝。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道：session 会话（流式、可调工具、有上下文）| oneshot 一次性（非流式、无工具、无上下文）。起草/核实/润色只能是 session。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限：read 只读 | propose 可提修改 | none 无工具。核实只能是 read；一次性角色只能是 none。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件，相对稿件仓库根，形如 roles/draft.md；会话角色的说明随运行指令发给助手。", maxLength: 200 } }, required: ["id", "agent", "model", "channel", "permission", "fallback"], additionalProperties: false } } }, required: ["roles"], additionalProperties: false },
    roleResolveInput: { type: "object", description: "#21 解析一个角色在某篇稿上的生效值。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, role: { type: "string", description: "角色 ID；省略时按稿件阶段取（verify→核实、polish→润色、其余→起草）。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, oneshot: { type: "object", description: "仅本次的临时指定（不落盘）。", properties: { agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false } }, required: [], additionalProperties: false } }, required: ["id"], additionalProperties: false },
    roleResolved: { type: "object", description: "#21 角色最终生效值（设计文档 §5.3 逐层覆盖），并写明每个字段来自哪一层。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false },
    roleOverrideInput: { type: "object", description: "#21 本稿都用：把某角色的 Agent/模型写进本稿 meta.yaml 的 overrides.roles 并提交；clear=true 清除本稿覆盖、回到全局。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, agent: { type: "string", description: "执行 Agent。#55 不再接受 ekko（内置 Ekko 已卸载）。", maxLength: 20, enum: ["hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, clear: { type: "boolean", description: "true 时清除本稿对该角色的覆盖（其他字段忽略）。" } }, required: ["id", "role"], additionalProperties: false },
    roleOverrideOutput: { type: "object", description: "本稿覆盖写入后的结果。", properties: { role: { type: "object", description: "#21 角色最终生效值（设计文档 §5.3 逐层覆盖），并写明每个字段来自哪一层。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false }, commit: { type: "string", description: "本次提交 SHA；内容未变时为空字符串。", maxLength: 64 } }, required: ["role", "commit"], additionalProperties: false },
    changeRewriteInput: { type: "object", description: "#22 换模型重写的检查或落库请求。", properties: { id: { type: "string", description: "稿件 ID。", minLength: 1, maxLength: 120 }, para: { type: "integer", description: "选段所在的段号（与 get_document 的 [n] 同一套，标题不计；从 1 开始），落库时先按它定位。", minimum: 1 }, quote: { type: "string", description: "被重写的原文：该段在 draft.md 里的完整原文（Markdown 原样）。", minLength: 1, maxLength: 2e4 }, after: { type: "string", description: "选中的新版文本；check=true 时省略。", maxLength: 1e5 }, model: { type: "object", description: "新版出自哪个模型（宿主模型目录的 provider 与模型名）；落库时必填，写进修改条目的 by。", properties: { provider: { type: "string", description: "模型提供商。", maxLength: 200 }, model: { type: "string", description: "模型名。", minLength: 1, maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, check: { type: "boolean", description: "true：只检查能否重写（阶段、角色权限、这段原文还对得上），不写任何文件；页面在调模型之前先问一次。" } }, required: ["id", "para", "quote"], additionalProperties: false },
    changeRewriteOutput: { type: "object", description: "#22 换模型重写的结果。", properties: { status: { type: "string", description: "refused 被闸门拒绝（已定稿 / 核实阶段 / 当前角色只读），什么都没写；ok 检查通过（仅 check）；proposed 已生成一条 pending 修改；stale 选段后正文改过、对不上这段（check 时什么都没写；落库时这条记为失效写入 changes）；blocked（#25）润色阶段新版改了数字或专名，这条记为 status=blocked 写入 changes、不能接受。", maxLength: 20, enum: ["refused", "ok", "proposed", "stale", "blocked"] }, message: { type: "string", description: "给人看的说明；refused 时以 REFUSAL_MARK 开头。", maxLength: 2e3 }, error: { type: "string", description: "refused 时的原因代码：stage_forbidden 或 role_forbidden。", maxLength: 40 }, stage: { type: "string", description: "refused 时稿件的阶段。", maxLength: 20 }, role: { type: "string", description: "按稿件阶段取的当前角色 ID（by.role 即它）。", maxLength: 20 }, para: { type: "integer", description: "重新定位后的段号（全文唯一命中时可能与请求的不同）。", minimum: 0 }, round: { type: "integer", description: "写入的轮次号（proposed，或落库时的 stale）。", minimum: 1 }, item_id: { type: "string", description: "写入的条目编号，恒为 c1。", maxLength: 20 }, commit: { type: "string", description: "写入的提交 SHA。", maxLength: 64 } }, required: ["status", "message"], additionalProperties: false },
    changeAdoptInput: { type: "object", description: "#45 无工具模式：页面把助手回复里 gongwen-changes 代码块解析出的修改交给服务端落库（items 为空时 ok=false、invalid_input）。", properties: { id: { type: "string", description: "稿件 ID（这一轮发起时的那篇）。", minLength: 1, maxLength: 120 }, base_hash: { type: "string", description: "这一轮 chat.prepare（no_tools）回的 body_hash，即随指令下发的那份正文的哈希；正文此后改过即 stale_base。", minLength: 1, maxLength: 64 }, items: { type: "array", description: "修改条目，1–50 条（与 propose_changes 的 items 同形）。", maxItems: 50, items: { type: "object", description: "一条修改。", properties: { para: { type: "integer", description: "原文所在段号（get_document 的 [n]），追加填 0。", minimum: 0 }, quote: { type: "string", description: "要替换的原文片段，须与正文逐字一致；空字符串表示在文末追加。", maxLength: 2e4 }, after: { type: "string", description: "修改后的文本；删除填空字符串。", maxLength: 1e5 }, reason: { type: "string", description: "修改理由，一句话。", maxLength: 2e3 }, basis: { type: "string", description: "依据，可省略。", maxLength: 500 } }, required: ["para", "quote", "after", "reason"], additionalProperties: false } } }, required: ["id", "base_hash", "items"], additionalProperties: false },
    changeAdoptOutput: { type: "object", description: "#45 change.adopt 的结果：成功时落成一轮 pending 修改（每条 via=no_tools），被拒时什么都没写。", properties: { ok: { type: "boolean", description: "true 已落成一轮修改；false 被拒，什么都没写（原因在 error 与 message）。" }, message: { type: "string", description: "给人看的说明；被拒时与 propose_changes 工具返回的文字同一套（以 REFUSAL_MARK 开头）。", maxLength: 2e3 }, error: { type: "string", description: "被拒原因代码：stage_forbidden（已定稿 / 归档 / 核实阶段）、role_forbidden（当前角色只读）、stale_base（正文在下发之后改过）、anchor_not_found / anchor_ambiguous（原文找不到 / 不唯一）。成功时省略。", maxLength: 40 }, stage: { type: "string", description: "stage_forbidden 时稿件的阶段。", maxLength: 20 }, body_hash: { type: "string", description: "stale_base 时正文当前的哈希。", maxLength: 64 }, problems: { type: "array", description: "anchor_* 时逐条列出对不上的条目。", maxItems: 50, items: { type: "object", description: "一条对不上的修改。", properties: { index: { type: "integer", description: "第几条（从 1 开始）。", minimum: 1 }, error: { type: "string", description: "anchor_not_found 找不到 / anchor_ambiguous 不唯一。", maxLength: 40 }, quote: { type: "string", description: "该条 quote 的前 80 字。", maxLength: 80 } }, required: ["index", "error", "quote"], additionalProperties: false } }, round: { type: "integer", description: "写入的轮次号（成功时）。", minimum: 1 }, count: { type: "integer", description: "本轮条数（成功时）。", minimum: 1 }, commit: { type: "string", description: "写入的提交 SHA（成功时）。", maxLength: 64 }, blocked: { type: "array", description: "润色阶段被自动校验拦截的条目（成功时；没有为空数组）。", maxItems: 50, items: { type: "object", description: "一条被拦截的修改。", properties: { id: { type: "string", description: "条目编号。", maxLength: 20 }, para: { type: "integer", description: "段号。", minimum: 0 }, reason: { type: "string", description: "拦截说明。", maxLength: 500 } }, required: ["id", "para", "reason"], additionalProperties: false } }, items: { type: "array", description: "本轮写入的条目（成功时），与 change.list 里的同形，页面按同一套修改卡渲染。", maxItems: 50, items: { type: "object", description: "一条修改。quote 为空字符串表示在文末追加 after。", properties: { id: { type: "string", description: "轮内编号，c1、c2…", maxLength: 20 }, para: { type: "integer", description: "提出时引用的段号，从 1 开始；0 表示追加。", minimum: 0 }, quote: { type: "string", description: "原文片段：被替换的连续原文，须在正文中逐字存在。", maxLength: 2e4 }, after: { type: "string", description: "修改后文本。", maxLength: 1e5 }, reason: { type: "string", description: "修改理由。", maxLength: 2e3 }, basis: { type: "string", description: "依据，可空字符串。", maxLength: 500 }, status: { type: "string", description: "pending 待处理、accepted 已接受、rejected 已拒绝、blocked 被校验拦截、stale 原文片段已不存在（失效，不猜位置）。", enum: ["pending", "accepted", "rejected", "blocked", "stale"] }, decided_at: { type: "string", description: "处理时间；未处理为空字符串。", maxLength: 40 }, by: { type: "object", description: "#21 这条修改出自哪个角色、Agent 与模型（changes/NNN.yaml 条目的 by）；#21 之前的旧条目没有该键。", properties: { role: { type: "string", description: "角色 ID（draft/verify/polish…），按提出时稿件阶段对应的角色。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent：ekko/hermes/dsh。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；对话栏未选模型、按 Agent 默认模型运行时为空字符串。", maxLength: 200 }, model: { type: "string", description: "实际使用的模型名（主模型失败改用备用模型时为备用模型）；未知时为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false }, via: { type: "string", description: "#22 这条修改的来源：rewrite = 换模型重写（划线选段后用另一个模型重写整段、两版并排选中新版落成的修改）；#45 no_tools = 无工具模式（执行 Agent 拿不到写作台工具时，助手把修改写进回复里的 gongwen-changes 代码块，页面解析后经 change.adopt 落成）；经 propose_changes 工具提出的条目没有该键。", maxLength: 20, enum: ["rewrite", "no_tools"] }, blocked_by: { type: "string", description: "#25 被润色自动校验拦截的原因（status=blocked 时）：number_changed 数字有变、name_changed 专名有变；其他条目省略。", enum: ["number_changed", "name_changed"] }, block_reason: { type: "string", description: "#25 拦截说明（给人看：原文与修改后各是哪些数字或专名）；未拦截省略。", maxLength: 500 } }, required: ["id", "para", "quote", "after", "reason", "basis", "status", "decided_at"], additionalProperties: false } } }, required: ["ok", "message"], additionalProperties: false },
    usageStatsOutput: { type: "object", description: "#22「用量与采纳」统计表。", properties: { rows: { type: "array", description: "每行一个「模型 × 文体」；没有模型名的条目（#21 之前 by 是字符串或缺失）归 model 为空字符串的「未知模型」行，排在最后。", maxItems: 2e3, items: { type: "object", description: "一行统计。", properties: { provider: { type: "string", description: "模型提供商；未知模型行为空字符串。", maxLength: 200 }, model: { type: "string", description: "模型名；空字符串 = 未知模型。", maxLength: 200 }, preset: { type: "string", description: "文体预设（meta.preset），旧稿缺省为 blank。", maxLength: 200 }, total: { type: "integer", description: "修改条数（含失效）。", minimum: 0 }, accepted: { type: "integer", description: "已接受。", minimum: 0 }, rejected: { type: "integer", description: "已拒绝。", minimum: 0 }, pending: { type: "integer", description: "待处理。", minimum: 0 }, stale: { type: "integer", description: "失效或被拦截（stale / blocked）。", minimum: 0 }, rewrite: { type: "integer", description: "其中来自换模型重写（via=rewrite）的条数。", minimum: 0 }, rate: { type: "number", description: "采纳率 = 已接受 ÷（已接受 + 已拒绝），0～1；一条都没决定时省略。", minimum: 0, maximum: 1 } }, required: ["provider", "model", "preset", "total", "accepted", "rejected", "pending", "stale", "rewrite"], additionalProperties: false } }, docs: { type: "integer", description: "扫描到的稿件篇数。", minimum: 0 }, items: { type: "integer", description: "修改条目总数。", minimum: 0 }, root: { type: "string", description: "稿件仓库根目录。", maxLength: 1e3 } }, required: ["rows", "docs", "items", "root"], additionalProperties: false },
    presetBasis: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false },
    presetSampleStats: { type: "object", description: "一篇范文的程序统计（不调模型，口径见 docs/CONTRACTS.md「范文统计」）。", properties: { chars: { type: "integer", description: "正文可见字符数（去 Markdown 标记与空白）。", minimum: 0 }, paragraphs: { type: "integer", description: "非标题、非表格的文字块数。", minimum: 0 }, sentences: { type: "integer", description: "句数（按 。！？；!?; 与换行切）。", minimum: 0 }, sentence_len: { type: "number", description: "平均句长（字），1 位小数。", minimum: 0 }, headings: { type: "object", description: "各级标题数。", properties: { h1: { type: "integer", description: "一级标题数。", minimum: 0 }, h2: { type: "integer", description: "二级标题数。", minimum: 0 }, h3: { type: "integer", description: "三级标题数。", minimum: 0 }, h4: { type: "integer", description: "四到六级标题数。", minimum: 0 } }, required: ["h1", "h2", "h3", "h4"], additionalProperties: false }, outline: { type: "object", description: "公文序号标题数（Word 转出的范文多半没有 # 标记）：50 字以内整行。", properties: { l1: { type: "integer", description: "「一、」级行数。", minimum: 0 }, l2: { type: "integer", description: "「（一）」级行数。", minimum: 0 } }, required: ["l1", "l2"], additionalProperties: false }, table: { type: "boolean", description: "是否含表格。" }, tables: { type: "integer", description: "表格块数。", minimum: 0 }, list: { type: "boolean", description: "是否含列表（- / 1.）。" }, bullets: { type: "integer", description: "无序列表行数。", minimum: 0 }, ordered: { type: "integer", description: "有序列表行数。", minimum: 0 }, numbers: { type: "object", description: "数字写法。", properties: { arabic: { type: "integer", description: "阿拉伯数字出现次数（正文与标题，不含表格）。", minimum: 0 }, chinese: { type: "integer", description: "汉字数字（后接量词/单位）出现次数。", minimum: 0 }, style: { type: "string", description: "arabic | chinese | mixed | none。", maxLength: 10, enum: ["arabic", "chinese", "mixed", "none"] } }, required: ["arabic", "chinese", "style"], additionalProperties: false }, openers: { type: "array", description: "常用起句：句首 2–4 字出现 ≥2 次的，最多 8 个。", maxItems: 8, items: { type: "object", description: "一个起句前缀。", properties: { text: { type: "string", description: "前缀。", maxLength: 10 }, count: { type: "integer", description: "次数。", minimum: 1 } }, required: ["text", "count"], additionalProperties: false } } }, required: ["chars", "paragraphs", "sentences", "sentence_len", "headings", "outline", "table", "tables", "list", "bullets", "ordered", "numbers", "openers"], additionalProperties: false },
    presetGetOutput: { type: "object", description: "#23 一个文体预设：本身的值、继承生效值、范文与统计、上次提取结果、问题。", properties: { preset: { type: "object", description: "preset.yaml 本身（不含继承）的规范值。", properties: { id: { type: "string", description: "预设 ID（目录名）。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 }, extends: { type: "string", description: "继承的预设 ID；不继承为空字符串。", maxLength: 40 }, skeleton: { type: "array", description: "骨架。", maxItems: 60, items: { type: "object", description: "骨架的一项：一个标题。", properties: { title: { type: "string", description: "标题文字。", maxLength: 100, minLength: 1 }, level: { type: "integer", description: "标题层级 1–3。", minimum: 1, maximum: 3 }, note: { type: "string", description: "写法说明，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["title", "level"], additionalProperties: false } }, rules: { type: "array", description: "硬规则。", maxItems: 80, items: { type: "object", description: "一条硬规则（§6.3 rules）。", properties: { id: { type: "string", description: "规则 ID（继承时按它覆盖）。", maxLength: 40, minLength: 1 }, text: { type: "string", description: "规则文字。", maxLength: 500, minLength: 1 }, level: { type: "string", description: "must 必须 | should 建议。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "检查方式：program 程序判定 | model 模型判定。本期只存，不跑（第 6 期 check.run）。", maxLength: 10, enum: ["program", "model"] }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["id", "text", "level", "check"], additionalProperties: false } }, title_patterns: { type: "array", description: "标题句式。", maxItems: 40, items: { type: "object", description: "一种标题句式（如「关于××的汇报」）。", properties: { text: { type: "string", description: "句式。", maxLength: 200, minLength: 1 }, example: { type: "string", description: "范文里的实例，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } }, measured: { type: "object", description: "style.measured：范文统计汇总（程序写，范围与合计）；没有范文为 {}。", properties: {}, required: [], additionalProperties: true }, params_ref: { type: "string", description: "style.params_ref：参数卡引用，本期只登记不读取。", maxLength: 300 }, samples: { type: "array", description: "samples：范文路径列表。", maxItems: 50, items: { type: "string", description: "范文路径。", maxLength: 200 } }, sample_policy: { type: "object", description: "范文用法（§6.4）。", properties: { pick: { type: "integer", description: "起草时挑几篇。", minimum: 0, maximum: 5 }, by: { type: "string", description: "挑法：similarity（标题与项目名关键字命中）。", maxLength: 20 }, excerpt_chars: { type: "integer", description: "每篇节选字数。", minimum: 200, maximum: 4e3 } }, required: ["pick", "by", "excerpt_chars"], additionalProperties: false }, roles: { type: "object", description: "对全局角色的覆盖（§5.3 文体预设层），按角色 ID 的键值表，原样。", properties: {}, required: [], additionalProperties: true } }, required: ["id", "name", "extends", "skeleton", "rules", "title_patterns", "measured", "params_ref", "samples", "sample_policy", "roles"], additionalProperties: false }, resolved: { type: "object", description: "继承后的生效值：父在前、子覆盖（docs/CONTRACTS.md「继承」）。", properties: { layers: { type: "array", description: "继承链，根在前、本预设在最后。", maxItems: 10, items: { type: "object", description: "一层。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 } }, required: ["id", "name"], additionalProperties: false } }, skeleton: { type: "array", description: "合并后的骨架，每项带 from。", maxItems: 120, items: { type: "object", description: "骨架的一项：一个标题。", properties: { title: { type: "string", description: "标题文字。", maxLength: 100, minLength: 1 }, level: { type: "integer", description: "标题层级 1–3。", minimum: 1, maximum: 3 }, note: { type: "string", description: "写法说明，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["title", "level"], additionalProperties: false } }, rules: { type: "array", description: "合并后的规则（按 id 覆盖），每条带 from。", maxItems: 160, items: { type: "object", description: "一条硬规则（§6.3 rules）。", properties: { id: { type: "string", description: "规则 ID（继承时按它覆盖）。", maxLength: 40, minLength: 1 }, text: { type: "string", description: "规则文字。", maxLength: 500, minLength: 1 }, level: { type: "string", description: "must 必须 | should 建议。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "检查方式：program 程序判定 | model 模型判定。本期只存，不跑（第 6 期 check.run）。", maxLength: 10, enum: ["program", "model"] }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["id", "text", "level", "check"], additionalProperties: false } }, title_patterns: { type: "array", description: "合并后的标题句式。", maxItems: 80, items: { type: "object", description: "一种标题句式（如「关于××的汇报」）。", properties: { text: { type: "string", description: "句式。", maxLength: 200, minLength: 1 }, example: { type: "string", description: "范文里的实例，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } }, measured: { type: "object", description: "生效的 style.measured（最近一层有统计的）。", properties: {}, required: [], additionalProperties: true }, roles: { type: "object", description: "逐角色逐字段合并后的角色覆盖。", properties: {}, required: [], additionalProperties: true }, fields: { type: "object", description: '标量字段来自哪一层：{measured, params_ref, sample_policy, "roles.<角色>.<字段>": 预设 ID}。', properties: {}, required: [], additionalProperties: true }, samples: { type: "array", description: "各层范文，本预设自己的在前。", maxItems: 150, items: { type: "object", description: "一篇。", properties: { preset: { type: "string", description: "所属预设。", maxLength: 40 }, path: { type: "string", description: "相对该预设目录的路径。", maxLength: 200 } }, required: ["preset", "path"], additionalProperties: false } } }, required: ["layers", "skeleton", "rules", "title_patterns", "measured", "roles", "fields", "samples"], additionalProperties: false }, samples: { type: "array", description: "本预设自己的范文：路径、原件、统计。", maxItems: 50, items: { type: "object", description: "一篇范文。", properties: { path: { type: "string", description: "转换后的 Markdown，相对预设目录：samples/<名>.md（办公文档为 samples/<原名>.<ext>.md）。", maxLength: 200 }, origin: { type: "string", description: "原件相对路径（办公文档）；文本类为空字符串。", maxLength: 200 }, missing: { type: "boolean", description: "preset.yaml 列了但文件不在时为 true。" }, stats: { type: "object", description: "一篇范文的程序统计（不调模型，口径见 docs/CONTRACTS.md「范文统计」）。", properties: { chars: { type: "integer", description: "正文可见字符数（去 Markdown 标记与空白）。", minimum: 0 }, paragraphs: { type: "integer", description: "非标题、非表格的文字块数。", minimum: 0 }, sentences: { type: "integer", description: "句数（按 。！？；!?; 与换行切）。", minimum: 0 }, sentence_len: { type: "number", description: "平均句长（字），1 位小数。", minimum: 0 }, headings: { type: "object", description: "各级标题数。", properties: { h1: { type: "integer", description: "一级标题数。", minimum: 0 }, h2: { type: "integer", description: "二级标题数。", minimum: 0 }, h3: { type: "integer", description: "三级标题数。", minimum: 0 }, h4: { type: "integer", description: "四到六级标题数。", minimum: 0 } }, required: ["h1", "h2", "h3", "h4"], additionalProperties: false }, outline: { type: "object", description: "公文序号标题数（Word 转出的范文多半没有 # 标记）：50 字以内整行。", properties: { l1: { type: "integer", description: "「一、」级行数。", minimum: 0 }, l2: { type: "integer", description: "「（一）」级行数。", minimum: 0 } }, required: ["l1", "l2"], additionalProperties: false }, table: { type: "boolean", description: "是否含表格。" }, tables: { type: "integer", description: "表格块数。", minimum: 0 }, list: { type: "boolean", description: "是否含列表（- / 1.）。" }, bullets: { type: "integer", description: "无序列表行数。", minimum: 0 }, ordered: { type: "integer", description: "有序列表行数。", minimum: 0 }, numbers: { type: "object", description: "数字写法。", properties: { arabic: { type: "integer", description: "阿拉伯数字出现次数（正文与标题，不含表格）。", minimum: 0 }, chinese: { type: "integer", description: "汉字数字（后接量词/单位）出现次数。", minimum: 0 }, style: { type: "string", description: "arabic | chinese | mixed | none。", maxLength: 10, enum: ["arabic", "chinese", "mixed", "none"] } }, required: ["arabic", "chinese", "style"], additionalProperties: false }, openers: { type: "array", description: "常用起句：句首 2–4 字出现 ≥2 次的，最多 8 个。", maxItems: 8, items: { type: "object", description: "一个起句前缀。", properties: { text: { type: "string", description: "前缀。", maxLength: 10 }, count: { type: "integer", description: "次数。", minimum: 1 } }, required: ["text", "count"], additionalProperties: false } } }, required: ["chars", "paragraphs", "sentences", "sentence_len", "headings", "outline", "table", "tables", "list", "bullets", "ordered", "numbers", "openers"], additionalProperties: false } }, required: ["path", "origin", "stats"], additionalProperties: false } }, baseline: { type: "object", description: "上次「提取」生效时的机器结果（extracted.yaml）；没有为三个空表。", properties: { skeleton: { type: "array", description: "骨架。", maxItems: 60, items: { type: "object", description: "骨架的一项：一个标题。", properties: { title: { type: "string", description: "标题文字。", maxLength: 100, minLength: 1 }, level: { type: "integer", description: "标题层级 1–3。", minimum: 1, maximum: 3 }, note: { type: "string", description: "写法说明，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["title", "level"], additionalProperties: false } }, rules: { type: "array", description: "规则。", maxItems: 80, items: { type: "object", description: "一条硬规则（§6.3 rules）。", properties: { id: { type: "string", description: "规则 ID（继承时按它覆盖）。", maxLength: 40, minLength: 1 }, text: { type: "string", description: "规则文字。", maxLength: 500, minLength: 1 }, level: { type: "string", description: "must 必须 | should 建议。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "检查方式：program 程序判定 | model 模型判定。本期只存，不跑（第 6 期 check.run）。", maxLength: 10, enum: ["program", "model"] }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["id", "text", "level", "check"], additionalProperties: false } }, title_patterns: { type: "array", description: "标题句式。", maxItems: 40, items: { type: "object", description: "一种标题句式（如「关于××的汇报」）。", properties: { text: { type: "string", description: "句式。", maxLength: 200, minLength: 1 }, example: { type: "string", description: "范文里的实例，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } } }, required: ["skeleton", "rules", "title_patterns"], additionalProperties: false }, problems: { type: "array", description: "配置问题（给人看）。", maxItems: 50, items: { type: "string", description: "一条。", maxLength: 500 } }, path: { type: "string", description: "preset.yaml 绝对路径。", maxLength: 1e3 } }, required: ["preset", "resolved", "samples", "baseline", "problems", "path"], additionalProperties: false },
    presetIdInput: { type: "object", description: "#23 指定一个文体预设。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40, minLength: 1 } }, required: ["id"], additionalProperties: false },
    presetListOutput: { type: "object", description: "#23 文体预设列表（presets/ 不存在时先建出厂「空白」并提交）。", properties: { items: { type: "array", description: "预设，空白在前，其余按名称。", maxItems: 200, items: { type: "object", description: "一个预设的摘要。", properties: { id: { type: "string", description: "ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 }, extends: { type: "string", description: "继承的预设 ID，没有为空。", maxLength: 40 }, samples: { type: "integer", description: "范文篇数。", minimum: 0 }, skeleton: { type: "integer", description: "骨架项数（本身）。", minimum: 0 }, rules: { type: "integer", description: "规则条数（本身）。", minimum: 0 }, problems: { type: "array", description: "问题。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 500 } } }, required: ["id", "name", "extends", "samples", "skeleton", "rules", "problems"], additionalProperties: false } }, root: { type: "string", description: "稿件仓库根。", maxLength: 1e3 }, created: { type: "boolean", description: "本次调用新建了出厂空白。" }, commit: { type: "string", description: "新建出厂空白的提交；没有为空。", maxLength: 64 } }, required: ["items", "root", "created", "commit"], additionalProperties: false },
    presetSaveInput: { type: "object", description: "#23 新建或保存文体预设。只改给出的键；其余键（skills/sources/gates/roles/ppt_rules/output、注释）原样保留。", properties: { id: { type: "string", description: "预设 ID：小写字母、数字、连字符，1–40 位。", maxLength: 40, minLength: 1 }, create: { type: "boolean", description: "true = 新建（ID 不能已存在，须给 name）。" }, name: { type: "string", description: "名称（重命名也用它；ID 不变）。", maxLength: 60 }, extends: { type: "string", description: "继承的预设 ID；空字符串 = 不继承。成环或不存在整批拒绝。", maxLength: 40 }, skeleton: { type: "array", description: "整表替换骨架。", maxItems: 60, items: { type: "object", description: "骨架的一项：一个标题。", properties: { title: { type: "string", description: "标题文字。", maxLength: 100, minLength: 1 }, level: { type: "integer", description: "标题层级 1–3；省略按 1。", minimum: 1, maximum: 3 }, note: { type: "string", description: "写法说明，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["title"], additionalProperties: false } }, rules: { type: "array", description: "整表替换规则。", maxItems: 80, items: { type: "object", description: "一条硬规则（保存时 id 可省略，自动编号）。", properties: { id: { type: "string", description: "规则 ID；省略时按顺序编 rule-n。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 500, minLength: 1 }, level: { type: "string", description: "must 必须 | should 建议；省略按 should。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "program | model；省略按 model。", maxLength: 10, enum: ["program", "model"] }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } }, title_patterns: { type: "array", description: "整表替换标题句式。", maxItems: 40, items: { type: "object", description: "一种标题句式（如「关于××的汇报」）。", properties: { text: { type: "string", description: "句式。", maxLength: 200, minLength: 1 }, example: { type: "string", description: "范文里的实例，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } }, sample_policy: { type: "object", description: "范文用法。", properties: { pick: { type: "integer", description: "起草时挑几篇。", minimum: 0, maximum: 5 }, by: { type: "string", description: "挑法。", maxLength: 20 }, excerpt_chars: { type: "integer", description: "每篇节选字数。", minimum: 200, maximum: 4e3 } }, required: [], additionalProperties: false }, baseline: { type: "object", description: "提取结果确认生效时带上这次的机器结果，写入 extracted.yaml（「重新提取」的比对底），与 preset.yaml 同一次提交。", properties: { skeleton: { type: "array", description: "骨架。", maxItems: 60, items: { type: "object", description: "骨架的一项：一个标题。", properties: { title: { type: "string", description: "标题文字。", maxLength: 100, minLength: 1 }, level: { type: "integer", description: "标题层级 1–3；省略按 1。", minimum: 1, maximum: 3 }, note: { type: "string", description: "写法说明，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["title"], additionalProperties: false } }, rules: { type: "array", description: "规则。", maxItems: 80, items: { type: "object", description: "一条硬规则（保存时 id 可省略，自动编号）。", properties: { id: { type: "string", description: "规则 ID；省略时按顺序编 rule-n。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 500, minLength: 1 }, level: { type: "string", description: "must 必须 | should 建议；省略按 should。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "program | model；省略按 model。", maxLength: 10, enum: ["program", "model"] }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } }, title_patterns: { type: "array", description: "标题句式。", maxItems: 40, items: { type: "object", description: "一种标题句式（如「关于××的汇报」）。", properties: { text: { type: "string", description: "句式。", maxLength: 200, minLength: 1 }, example: { type: "string", description: "范文里的实例，可省略。", maxLength: 200 }, basis: { type: "array", description: "依据，最多 5 条；人工添加的条目可省略。", maxItems: 5, items: { type: "object", description: "依据：这一条出自哪篇范文的哪一处。", properties: { sample: { type: "string", description: "范文路径，相对预设目录，如 samples/年度工作汇报.md。", maxLength: 200 }, at: { type: "string", description: "位置：「第 n 段」或「标题「…」」（段号与稿件同一口径：[n] 不含标题行）。", maxLength: 100 }, quote: { type: "string", description: "原文片段（逐字摘自范文）。", maxLength: 300 }, verified: { type: "boolean", description: "页面核对过：原文片段确实出现在该范文的该块里为 true；对不上为 false；省略 = 未核对（人工添加）。" } }, required: ["sample", "at", "quote"], additionalProperties: false } }, from: { type: "string", description: "继承生效值里这一条来自哪个预设（ID）；只在 resolved 里出现。", maxLength: 40 } }, required: ["text"], additionalProperties: false } } }, required: [], additionalProperties: false } }, required: ["id"], additionalProperties: false },
    presetSaveOutput: { type: "object", description: "#23 保存结果（页面随后用 preset.get 重读）。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, commit: { type: "string", description: "提交 SHA；内容没变为空。", maxLength: 64 }, created: { type: "boolean", description: "是否新建。" } }, required: ["id", "commit", "created"], additionalProperties: false },
    presetRemoveOutput: { type: "object", description: "#23 删除结果。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, commit: { type: "string", description: "提交 SHA。", maxLength: 64 } }, required: ["id", "commit"], additionalProperties: false },
    presetAddSamplesInput: { type: "object", description: "#23 范文入库：文本类（.md/.txt）直接落，办公文档（.docx/.doc/.pdf/.rtf/.odt，#58 起另收 .xlsx/.pptx/.csv）转 Markdown（convert.mjs，内置优先），原件与 .md 同一次提交。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40, minLength: 1 }, files: { type: "array", description: "文件，最多 5 个；base64 合计须在宿主 2MB JSON 限内（页面按大小分批）。", maxItems: 5, items: { type: "object", description: "一个文件。", properties: { name: { type: "string", description: "原文件名。", maxLength: 200, minLength: 1 }, data_base64: { type: "string", description: "文件内容 base64（单个原件不超过 1,400,000 字节）。", maxLength: 19e5, minLength: 1 } }, required: ["name", "data_base64"], additionalProperties: false } } }, required: ["id", "files"], additionalProperties: false },
    samplesResult: { type: "object", description: "#23 范文入库任务的结果。", properties: { preset_id: { type: "string", description: "预设 ID。", maxLength: 40 }, commit: { type: "string", description: "提交 SHA；一篇都没入库为空。", maxLength: 64 }, added: { type: "array", description: "入库的范文。", maxItems: 5, items: { type: "object", description: "一篇。", properties: { name: { type: "string", description: "原文件名。", maxLength: 200 }, path: { type: "string", description: "Markdown 路径（相对预设目录）。", maxLength: 200 }, origin: { type: "string", description: "原件路径；文本类为空。", maxLength: 200 }, stats: { type: "object", description: "一篇范文的程序统计（不调模型，口径见 docs/CONTRACTS.md「范文统计」）。", properties: { chars: { type: "integer", description: "正文可见字符数（去 Markdown 标记与空白）。", minimum: 0 }, paragraphs: { type: "integer", description: "非标题、非表格的文字块数。", minimum: 0 }, sentences: { type: "integer", description: "句数（按 。！？；!?; 与换行切）。", minimum: 0 }, sentence_len: { type: "number", description: "平均句长（字），1 位小数。", minimum: 0 }, headings: { type: "object", description: "各级标题数。", properties: { h1: { type: "integer", description: "一级标题数。", minimum: 0 }, h2: { type: "integer", description: "二级标题数。", minimum: 0 }, h3: { type: "integer", description: "三级标题数。", minimum: 0 }, h4: { type: "integer", description: "四到六级标题数。", minimum: 0 } }, required: ["h1", "h2", "h3", "h4"], additionalProperties: false }, outline: { type: "object", description: "公文序号标题数（Word 转出的范文多半没有 # 标记）：50 字以内整行。", properties: { l1: { type: "integer", description: "「一、」级行数。", minimum: 0 }, l2: { type: "integer", description: "「（一）」级行数。", minimum: 0 } }, required: ["l1", "l2"], additionalProperties: false }, table: { type: "boolean", description: "是否含表格。" }, tables: { type: "integer", description: "表格块数。", minimum: 0 }, list: { type: "boolean", description: "是否含列表（- / 1.）。" }, bullets: { type: "integer", description: "无序列表行数。", minimum: 0 }, ordered: { type: "integer", description: "有序列表行数。", minimum: 0 }, numbers: { type: "object", description: "数字写法。", properties: { arabic: { type: "integer", description: "阿拉伯数字出现次数（正文与标题，不含表格）。", minimum: 0 }, chinese: { type: "integer", description: "汉字数字（后接量词/单位）出现次数。", minimum: 0 }, style: { type: "string", description: "arabic | chinese | mixed | none。", maxLength: 10, enum: ["arabic", "chinese", "mixed", "none"] } }, required: ["arabic", "chinese", "style"], additionalProperties: false }, openers: { type: "array", description: "常用起句：句首 2–4 字出现 ≥2 次的，最多 8 个。", maxItems: 8, items: { type: "object", description: "一个起句前缀。", properties: { text: { type: "string", description: "前缀。", maxLength: 10 }, count: { type: "integer", description: "次数。", minimum: 1 } }, required: ["text", "count"], additionalProperties: false } } }, required: ["chars", "paragraphs", "sentences", "sentence_len", "headings", "outline", "table", "tables", "list", "bullets", "ordered", "numbers", "openers"], additionalProperties: false } }, required: ["name", "path", "origin", "stats"], additionalProperties: false } }, errors: { type: "array", description: "没入库的文件与原因。", maxItems: 5, items: { type: "object", description: "一个。", properties: { name: { type: "string", description: "原文件名。", maxLength: 200 }, error: { type: "string", description: "原因。", maxLength: 500 } }, required: ["name", "error"], additionalProperties: false } } }, required: ["preset_id", "commit", "added", "errors"], additionalProperties: false },
    presetExtractOutput: { type: "object", description: "#23 提取准备：分好块、按段编号的范文（模型调用在页面）。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 }, chunks: { type: "array", description: "要送给模型的块（一篇范文或其中按一级标题切出的一段）。", maxItems: 8, items: { type: "object", description: "一块。", properties: { sample: { type: "string", description: "范文路径。", maxLength: 200 }, part: { type: "integer", description: "第几块。", minimum: 1 }, parts: { type: "integer", description: "该范文共几块。", minimum: 1 }, text: { type: "string", description: "按段编号的文本：[n] 段落，[标题] 标题行。", maxLength: 12500 }, chars: { type: "integer", description: "字数。", minimum: 0 } }, required: ["sample", "part", "parts", "text", "chars"], additionalProperties: false } }, skipped: { type: "array", description: "未参与提取的范文或部分，及原因（如实报给用户）。", maxItems: 60, items: { type: "object", description: "一项。", properties: { sample: { type: "string", description: "范文路径。", maxLength: 200 }, reason: { type: "string", description: "原因。", maxLength: 300 } }, required: ["sample", "reason"], additionalProperties: false } }, role: { type: "object", description: "extract 角色的生效值（全局 roles.yaml → 本预设 roles），页面按它选模型调 models.respond。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false } }, required: ["id", "name", "chunks", "skipped", "role"], additionalProperties: false },
    contextItem: { type: "object", description: "上下文包的一块（§7.4）。", properties: { id: { type: "string", description: "块 ID：role / skeleton / rules / style / sample:<预设>/<路径> / lexicon / materials:<数据源 ID>（未检索时为 materials）/ tools。", maxLength: 300 }, kind: { type: "string", description: "类型。", maxLength: 20, enum: ["role", "skeleton", "rules", "style", "sample", "lexicon", "materials", "tools"] }, label: { type: "string", description: "类型中文名。", maxLength: 20 }, source: { type: "string", description: "来源文件。", maxLength: 300 }, chars: { type: "integer", description: "字数。", minimum: 0 }, preview: { type: "string", description: "前 300 字预览。", maxLength: 300 }, enabled: { type: "boolean", description: "本次是否带入运行指令。" }, locked: { type: "boolean", description: "不可取消（角色指令与运行规则）。" }, placeholder: { type: "boolean", description: "占位：本期未接入或本次未检索（口径条目第 6 期；核实等阶段不检索资料），内容为空。" }, note: { type: "string", description: "说明：挑选理由、截短、占位原因。", maxLength: 300 }, text: { type: "string", description: "这一块的全文（拼进运行指令的就是它）。", maxLength: 2e4 }, status: { type: "string", description: "资料块（kind=materials）：ok 已命中、empty 没有命中、unavailable 不可用（原因在 note 与 text 里）。", enum: ["ok", "empty", "unavailable"] }, entries: { type: "array", description: "资料块：本次带入的每条命中（截断后剩下的）。", maxItems: 40, items: { type: "object", description: "#24 资料块里的一条命中（每条都带来源类型与出处）。", properties: { type: { type: "string", description: "来源类型：doc 本稿资料、local 本地文件库、zzk MCP 知识库（含 wiki 与 #59 通用 MCP；键名沿用历史的 zzk）、http HTTP 知识库（#59）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题：MCP / HTTP 知识库为文档标题或 wiki 页面名；本地与本稿资料省略。", maxLength: 300 }, path: { type: "string", description: "路径：本地文件库为文件路径（家目录写作 ~）；本稿资料为相对稿件目录的 origin/… 或 assets/…；MCP 知识库省略。", maxLength: 1e3 }, locator: { type: "string", description: "定位：本地与本稿资料「第 n 行（第 k 段）」；MCP 知识库「第 n 块」；wiki「wiki:<slug>」。", maxLength: 200 }, quote: { type: "string", description: "命中处节选（最多 300 字）。", maxLength: 300 }, mode: { type: "string", description: "检索方式：fts（FTS5 trigram）、like（两字词）、fts+like、grep（本稿逐行）、hybrid/semantic/keyword（MCP 知识库）、wiki、mcp（#59 通用 MCP 工具）、dify/ragflow/fastgpt/custom（#59 HTTP 知识库）。", maxLength: 40 }, heading: { type: "string", description: "本地文件里命中段所在的最近一级标题；没有省略。", maxLength: 120 }, source_id: { type: "string", description: "来自哪个数据源（sources.yaml 的 id）。", maxLength: 40 } }, required: ["type", "locator", "quote", "mode"], additionalProperties: false } } }, required: ["id", "kind", "label", "source", "chars", "preview", "enabled", "text"], additionalProperties: false },
    contextPreviewInput: { type: "object", description: "#23 「引用内容」面板：看本稿本次运行的上下文包。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, role: { type: "string", description: "角色 ID；省略按当前阶段。", maxLength: 20, enum: ["draft", "verify", "polish"] }, off: { type: "array", description: "本次临时取消的块 ID（不写文件）。", maxItems: 40, items: { type: "string", description: "块 ID。", maxLength: 300 } }, query: { type: "string", description: "#24 检索用的修改要求（可省略，只用稿件信息）。", maxLength: 2e3 }, no_tools: { type: "boolean", description: "#45 与 chat.prepare 的 no_tools 同义：面板按无工具模式拼（角色块里带正文）；省略为 false。" } }, required: ["id"], additionalProperties: false },
    contextPreviewOutput: { type: "object", description: "#23 上下文包（与 chat.prepare 拼进运行指令的同一份）。", properties: { items: { type: "array", description: "按 §7.4 顺序的块。", maxItems: 40, items: { type: "object", description: "上下文包的一块（§7.4）。", properties: { id: { type: "string", description: "块 ID：role / skeleton / rules / style / sample:<预设>/<路径> / lexicon / materials:<数据源 ID>（未检索时为 materials）/ tools。", maxLength: 300 }, kind: { type: "string", description: "类型。", maxLength: 20, enum: ["role", "skeleton", "rules", "style", "sample", "lexicon", "materials", "tools"] }, label: { type: "string", description: "类型中文名。", maxLength: 20 }, source: { type: "string", description: "来源文件。", maxLength: 300 }, chars: { type: "integer", description: "字数。", minimum: 0 }, preview: { type: "string", description: "前 300 字预览。", maxLength: 300 }, enabled: { type: "boolean", description: "本次是否带入运行指令。" }, locked: { type: "boolean", description: "不可取消（角色指令与运行规则）。" }, placeholder: { type: "boolean", description: "占位：本期未接入或本次未检索（口径条目第 6 期；核实等阶段不检索资料），内容为空。" }, note: { type: "string", description: "说明：挑选理由、截短、占位原因。", maxLength: 300 }, text: { type: "string", description: "这一块的全文（拼进运行指令的就是它）。", maxLength: 2e4 }, status: { type: "string", description: "资料块（kind=materials）：ok 已命中、empty 没有命中、unavailable 不可用（原因在 note 与 text 里）。", enum: ["ok", "empty", "unavailable"] }, entries: { type: "array", description: "资料块：本次带入的每条命中（截断后剩下的）。", maxItems: 40, items: { type: "object", description: "#24 资料块里的一条命中（每条都带来源类型与出处）。", properties: { type: { type: "string", description: "来源类型：doc 本稿资料、local 本地文件库、zzk MCP 知识库（含 wiki 与 #59 通用 MCP；键名沿用历史的 zzk）、http HTTP 知识库（#59）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题：MCP / HTTP 知识库为文档标题或 wiki 页面名；本地与本稿资料省略。", maxLength: 300 }, path: { type: "string", description: "路径：本地文件库为文件路径（家目录写作 ~）；本稿资料为相对稿件目录的 origin/… 或 assets/…；MCP 知识库省略。", maxLength: 1e3 }, locator: { type: "string", description: "定位：本地与本稿资料「第 n 行（第 k 段）」；MCP 知识库「第 n 块」；wiki「wiki:<slug>」。", maxLength: 200 }, quote: { type: "string", description: "命中处节选（最多 300 字）。", maxLength: 300 }, mode: { type: "string", description: "检索方式：fts（FTS5 trigram）、like（两字词）、fts+like、grep（本稿逐行）、hybrid/semantic/keyword（MCP 知识库）、wiki、mcp（#59 通用 MCP 工具）、dify/ragflow/fastgpt/custom（#59 HTTP 知识库）。", maxLength: 40 }, heading: { type: "string", description: "本地文件里命中段所在的最近一级标题；没有省略。", maxLength: 120 }, source_id: { type: "string", description: "来自哪个数据源（sources.yaml 的 id）。", maxLength: 40 } }, required: ["type", "locator", "quote", "mode"], additionalProperties: false } } }, required: ["id", "kind", "label", "source", "chars", "preview", "enabled", "text"], additionalProperties: false } }, chars: { type: "integer", description: "拼好的运行指令总字数。", minimum: 0 }, preset: { type: "object", description: "本稿文体（继承解析后）。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 }, problems: { type: "array", description: "问题（文体已删除、继承成环等，已按空白拼装）。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 500 } } }, required: ["id", "name", "problems"], additionalProperties: false }, role: { type: "string", description: "角色 ID。", maxLength: 20 } }, required: ["items", "chars", "preset", "role"], additionalProperties: false },
    verifyStartInput: { type: "object", description: "#25 开核实：为本稿另起一条独立核实会话。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, agent: { type: "string", description: "执行 Agent；省略按核实角色。#55 不再接受 ekko。", maxLength: 10, enum: ["hermes", "dsh"] }, no_tools: { type: "boolean", description: "#55 无工具核实：页面已认定这个 Agent 在本稿拿不到写作台工具。为 true 时指令里不提任何工具，正文随指令下发，清单写进回复的 gongwen-review 代码块（页面经 verify.submit_text 交回）；省略为工具核实（指令与 #53 相同）。" }, by: { type: "object", description: "页面本次运行核实会话实际用的角色与模型（同 runBy）；清单按它记 by。省略时按核实角色配置的模型记。", properties: { role: { type: "string", description: "角色 ID，固定 verify。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；未知为空字符串。", maxLength: 200 }, model: { type: "string", description: "模型名；未知为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false } }, required: ["id"], additionalProperties: false },
    verifyStartOutput: { type: "object", description: "#25 开核实结果：页面用 session_id 建连接，用 instructions 运行一次。", properties: { session_id: { type: "string", description: "新建的核实会话 ID（已写入 meta.verify_session_id）。", maxLength: 200 }, agent: { type: "string", description: "执行 Agent。", maxLength: 10, enum: ["hermes", "dsh"] }, instructions: { type: "string", description: "核实会话的运行指令：只含正文、来源清单、数据台账、文体硬规则。", maxLength: 2e4 }, role: { type: "object", description: "核实角色的生效值（权限固定只读）。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false }, archived: { type: "boolean", description: "会话已在宿主归档（不进 Studio 列表）。" }, stage: { type: "string", description: "开核实后的阶段（verify）。", maxLength: 20 }, commit: { type: "string", description: "写 verify_session_id 与阶段的提交。", maxLength: 64 }, body_hash: { type: "string", description: "当前正文 SHA-256。", maxLength: 64 } }, required: ["session_id", "agent", "instructions", "role", "archived", "stage", "commit", "body_hash"], additionalProperties: false },
    verifySubmitTextInput: { type: "object", description: "#55 无工具核实交清单：页面从核实会话回复里的 gongwen-review 代码块解析出清单交到这里，服务端只调 submit_review 同一个 submitReview。", properties: { id: { type: "string", description: "稿件 ID（这次核实发起时的那篇）。", minLength: 1, maxLength: 120 }, session_id: { type: "string", description: "这次核实会话的 ID（verify.start 回的 session_id）；与 meta.verify_session_id 不同即 session_mismatch。", minLength: 1, maxLength: 200 }, base_hash: { type: "string", description: "这次核实下发的正文哈希（verify.start 回的 body_hash）；正文此后改过即 stale_base。", minLength: 1, maxLength: 64 }, verify_token: { type: "string", description: "代码块里模型原样抄回的核实令牌；对不上即 session_mismatch（证明清单出自这次核实的运行指令）。", minLength: 1, maxLength: 100 }, issues: { type: "array", description: "问题，0–100 条（与 submit_review 的 issues 同形）。", maxItems: 100, items: { type: "object", description: "一条问题。", properties: { para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "逐字照抄有问题的原文；可为空字符串。", maxLength: 300 }, issue: { type: "string", description: "问题是什么。", maxLength: 1e3, minLength: 1 }, basis: { type: "string", description: "依据，可省略。", maxLength: 500 }, severity: { type: "string", description: "high 严重 / medium 一般 / low 提示。", maxLength: 10, enum: ["high", "medium", "low"] } }, required: ["para", "quote", "issue", "severity"], additionalProperties: false } }, summary: { type: "string", description: "一两句小结，可省略。", maxLength: 2e3 } }, required: ["id", "session_id", "base_hash", "verify_token", "issues"], additionalProperties: false },
    verifySubmitTextOutput: { type: "object", description: "#55 verify.submit_text 的结果：成功时写一份 review/NNN.yaml（每条 via=no_tools），被拒时什么都没写。", properties: { ok: { type: "boolean", description: "true 已交上清单；false 被拒（原因在 error 与 message）。" }, message: { type: "string", description: "给人看的说明；被拒时与 submit_review 工具返回的文字同一套（以【…清单未提交】开头）。", maxLength: 2e3 }, error: { type: "string", description: "被拒原因代码（与 submit_review 相同）：stage_forbidden（已定稿 / 不在核实阶段）、session_mismatch（不是这次核实会话或令牌对不上）、stale_base（正文在下发之后改过）。成功时省略。", maxLength: 40 }, body_hash: { type: "string", description: "stale_base 时正文当前的哈希。", maxLength: 64 }, round: { type: "integer", description: "第几份清单（成功时）。", minimum: 1 }, count: { type: "integer", description: "条数（成功时，可为 0）。", minimum: 0 } }, required: ["ok", "message"], additionalProperties: false },
    verifyGetOutput: { type: "object", description: "#25 核实台：清单、闸门、最近一次自动校验。", properties: { rounds: { type: "array", description: "核实清单，旧的在前，最多 50 份。", maxItems: 50, items: { type: "object", description: "#25 一份核实清单（稿件 review/NNN.yaml，一次核实一个文件）。只出清单，不改正文（R2）。", properties: { round: { type: "integer", description: "第几份。", minimum: 1 }, body_hash: { type: "string", description: "核实时的正文 SHA-256。", maxLength: 64 }, session_id: { type: "string", description: "提交清单的核实会话 ID。", maxLength: 200 }, created_at: { type: "string", description: "提交时间（ISO 8601）。", maxLength: 40 }, summary: { type: "string", description: "核实小结；没有为空字符串。", maxLength: 2e3 }, by: { type: "object", description: "核实所用的角色、Agent 与模型；页面在 verify.start 后报一次，submit_review 按它记。", properties: { role: { type: "string", description: "角色 ID，核实固定为 verify。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；未知为空字符串。", maxLength: 200 }, model: { type: "string", description: "模型名；未知为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false }, issues: { type: "array", description: "问题，最多 100 条；没有问题为空数组。", maxItems: 100, items: { type: "object", description: "核实清单的一条问题（review/NNN.yaml issues[]）。", properties: { id: { type: "string", description: "清单内编号 v1、v2…", maxLength: 20 }, para: { type: "integer", description: "段号（[n]，标题为 0）；按原文重新定位过。", minimum: 0 }, quote: { type: "string", description: "有问题的原文片段。", maxLength: 300 }, issue: { type: "string", description: "问题描述。", maxLength: 1e3 }, basis: { type: "string", description: "依据：来源编号与原文、台账名目，或「无出处」。", maxLength: 500 }, severity: { type: "string", description: "high 严重 / medium 一般 / low 提示。", maxLength: 10, enum: ["high", "medium", "low"] }, status: { type: "string", description: "open 待处理 / ack 已知悉 / resolved 已解决。", maxLength: 10, enum: ["open", "ack", "resolved"] }, located: { type: "boolean", description: "原文片段在提交时的正文里找得到（false = 只按模型给的段号记录）。" }, via: { type: "string", description: "#55 这条的来源：no_tools＝无工具核实（页面解析回复里的 gongwen-review 代码块经 verify.submit_text 交上来）；经 submit_review 工具交的与 #55 之前的旧清单省略。", maxLength: 20, enum: ["no_tools"] }, status_at: { type: "string", description: "最近一次处理时间；没处理过省略。", maxLength: 40 } }, required: ["id", "para", "quote", "issue", "basis", "severity", "status", "located"], additionalProperties: false } } }, required: ["round", "body_hash", "session_id", "created_at", "summary", "issues"], additionalProperties: false } }, verify_session_id: { type: "string", description: "本稿核实会话 ID；没开过为空字符串。", maxLength: 200 }, body_hash: { type: "string", description: "当前正文 SHA-256。", maxLength: 64 }, stage: { type: "string", description: "当前阶段。", maxLength: 20 }, gates: { type: "object", description: "#25 三道闸门（设计 §3.2 gates、§8）。", properties: { verify: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false }, polish: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false }, check: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false } }, required: ["verify", "polish", "check"], additionalProperties: false }, required: { type: "object", description: "#25 本稿文体预设标为必过（preset.yaml gates.<闸>: required，沿 extends 继承）的闸门；没写或 optional 为 false。", properties: { verify: { type: "boolean", description: "核实必过。" }, polish: { type: "boolean", description: "润色必过。" }, check: { type: "boolean", description: "校验必过。" } }, required: ["verify", "polish", "check"], additionalProperties: false }, check: { type: "object", description: "#25 自动校验结果（check.run 任务完成后；也写稿件 review/check.yaml）。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, body_hash: { type: "string", description: "校验时的正文 SHA-256。", maxLength: 64 }, checked_at: { type: "string", description: "校验时间（ISO 8601）。", maxLength: 40 }, passed: { type: "boolean", description: "没有 error 级问题。" }, counts: { type: "object", description: "各级条数。", properties: { error: { type: "integer", description: "错误。", minimum: 0 }, warn: { type: "integer", description: "警告。", minimum: 0 }, info: { type: "integer", description: "提示。", minimum: 0 } }, required: ["error", "warn", "info"], additionalProperties: false }, numbers: { type: "array", description: "数字一致性（正文对台账与来源）。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, names: { type: "array", description: "专名口径一致。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, style: { type: "array", description: "文体规则（check: program）。", maxItems: 200, items: { type: "object", description: "#25 自动校验（不经模型）的一条结果。", properties: { id: { type: "string", description: "编号：数字 n1…、专名 m1…、文体 s1…", maxLength: 20 }, kind: { type: "string", description: "number 数字 / name 专名 / style 文体规则。", maxLength: 10, enum: ["number", "name", "style"] }, level: { type: "string", description: "error 错误（拦闸）/ warn 警告 / info 提示。", maxLength: 10, enum: ["error", "warn", "info"] }, para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "原文片段（所在句子）。", maxLength: 300 }, message: { type: "string", description: "说明（中文）。", maxLength: 600 }, basis: { type: "string", description: "依据：台账名目与出处、来源条目、口径库或文体规则编号。", maxLength: 400 }, rule_id: { type: "string", description: "文体规则编号（kind=style）；其余省略。", maxLength: 40 } }, required: ["id", "kind", "level", "para", "quote", "message", "basis"], additionalProperties: false } }, skipped: { type: "array", description: "check: program 但程序认不出的规则（写明原因，不静默）。", maxItems: 80, items: { type: "object", description: "一条。", properties: { rule_id: { type: "string", description: "规则编号。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 200 }, reason: { type: "string", description: "原因。", maxLength: 400 } }, required: ["rule_id", "text", "reason"], additionalProperties: false } }, ledger_file: { type: "string", description: "用到的台账文件（相对仓库根）。", maxLength: 200 }, problems: { type: "array", description: "台账、口径库读不出等问题；没有为空数组。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 300 } }, gate_written: { type: "boolean", description: "是否写了校验闸门（冻结稿不写）。" }, commit: { type: "string", description: "本次提交 SHA；没写为空字符串。", maxLength: 64 } }, required: ["doc_id", "body_hash", "checked_at", "passed", "counts", "numbers", "names", "style", "skipped", "ledger_file", "problems", "gate_written", "commit"], additionalProperties: false } }, required: ["rounds", "verify_session_id", "body_hash", "stage", "gates", "required"], additionalProperties: false },
    verifyAckInput: { type: "object", description: "#25 处理核实清单条目。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, round: { type: "integer", description: "第几份。", minimum: 1 }, issue_ids: { type: "array", description: "条目编号，1–100 条。", maxItems: 100, items: { type: "string", description: "编号。", maxLength: 20 } }, status: { type: "string", description: "ack 已知悉 / resolved 已解决 / open 重新打开。", maxLength: 10, enum: ["ack", "resolved", "open"] } }, required: ["id", "round", "issue_ids", "status"], additionalProperties: false },
    verifyAckOutput: { type: "object", description: "#25 处理后的清单。", properties: { review: { type: "object", description: "#25 一份核实清单（稿件 review/NNN.yaml，一次核实一个文件）。只出清单，不改正文（R2）。", properties: { round: { type: "integer", description: "第几份。", minimum: 1 }, body_hash: { type: "string", description: "核实时的正文 SHA-256。", maxLength: 64 }, session_id: { type: "string", description: "提交清单的核实会话 ID。", maxLength: 200 }, created_at: { type: "string", description: "提交时间（ISO 8601）。", maxLength: 40 }, summary: { type: "string", description: "核实小结；没有为空字符串。", maxLength: 2e3 }, by: { type: "object", description: "核实所用的角色、Agent 与模型；页面在 verify.start 后报一次，submit_review 按它记。", properties: { role: { type: "string", description: "角色 ID，核实固定为 verify。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 40 }, provider: { type: "string", description: "模型提供商；未知为空字符串。", maxLength: 200 }, model: { type: "string", description: "模型名；未知为空字符串。", maxLength: 200 } }, required: ["role", "agent", "provider", "model"], additionalProperties: false }, issues: { type: "array", description: "问题，最多 100 条；没有问题为空数组。", maxItems: 100, items: { type: "object", description: "核实清单的一条问题（review/NNN.yaml issues[]）。", properties: { id: { type: "string", description: "清单内编号 v1、v2…", maxLength: 20 }, para: { type: "integer", description: "段号（[n]，标题为 0）；按原文重新定位过。", minimum: 0 }, quote: { type: "string", description: "有问题的原文片段。", maxLength: 300 }, issue: { type: "string", description: "问题描述。", maxLength: 1e3 }, basis: { type: "string", description: "依据：来源编号与原文、台账名目，或「无出处」。", maxLength: 500 }, severity: { type: "string", description: "high 严重 / medium 一般 / low 提示。", maxLength: 10, enum: ["high", "medium", "low"] }, status: { type: "string", description: "open 待处理 / ack 已知悉 / resolved 已解决。", maxLength: 10, enum: ["open", "ack", "resolved"] }, located: { type: "boolean", description: "原文片段在提交时的正文里找得到（false = 只按模型给的段号记录）。" }, via: { type: "string", description: "#55 这条的来源：no_tools＝无工具核实（页面解析回复里的 gongwen-review 代码块经 verify.submit_text 交上来）；经 submit_review 工具交的与 #55 之前的旧清单省略。", maxLength: 20, enum: ["no_tools"] }, status_at: { type: "string", description: "最近一次处理时间；没处理过省略。", maxLength: 40 } }, required: ["id", "para", "quote", "issue", "basis", "severity", "status", "located"], additionalProperties: false } } }, required: ["round", "body_hash", "session_id", "created_at", "summary", "issues"], additionalProperties: false }, commit: { type: "string", description: "提交 SHA。", maxLength: 64 } }, required: ["review", "commit"], additionalProperties: false },
    gatePassInput: { type: "object", description: "#25 人工过闸：核实通过 / 润色完成（校验闸由 check.run 自动写）。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, gate: { type: "string", description: "verify 或 polish。", maxLength: 10, enum: ["verify", "polish"] } }, required: ["id", "gate"], additionalProperties: false },
    gatePassOutput: { type: "object", description: "#25 过闸结果。", properties: { gates: { type: "object", description: "#25 三道闸门（设计 §3.2 gates、§8）。", properties: { verify: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false }, polish: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false }, check: { type: "object", description: "一道闸门：state = none 未过、valid 有效（记录的正文哈希等于当前正文）、stale 已作废（正文在过闸后改过，需重过）。", properties: { state: { type: "string", description: "none / valid / stale。", maxLength: 10, enum: ["none", "valid", "stale"] }, passed_at: { type: "string", description: "过闸时间（ISO 8601）；未过为空字符串。", maxLength: 40 }, body_hash: { type: "string", description: "过闸时的正文 SHA-256；未过为空字符串。", maxLength: 64 } }, required: ["state", "passed_at", "body_hash"], additionalProperties: false } }, required: ["verify", "polish", "check"], additionalProperties: false }, commit: { type: "string", description: "提交 SHA。", maxLength: 64 }, body_hash: { type: "string", description: "记下的正文 SHA-256。", maxLength: 64 } }, required: ["gates", "commit", "body_hash"], additionalProperties: false },
    docDiffInput: { type: "object", description: "#25 本轮修改对上一版。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, from: { type: "string", description: "对比的旧版提交 SHA；省略为正文上一次不同的版本。", maxLength: 64 } }, required: ["id"], additionalProperties: false },
    docDiffOutput: { type: "object", description: "#25 两版正文按段比较（红删绿增由页面渲染）。", properties: { from: { type: "string", description: "旧版提交 SHA；没有更早的版本为空字符串。", maxLength: 64 }, from_at: { type: "string", description: "旧版提交时间。", maxLength: 40 }, from_note: { type: "string", description: "旧版提交说明。", maxLength: 500 }, to: { type: "string", description: "固定 working（当前正文）。", maxLength: 20 }, blocks: { type: "array", description: "有差异的段，最多 300 段。", maxItems: 300, items: { type: "object", description: "一段。", properties: { para: { type: "integer", description: "新版段号（删除的段记前一段的段号）。", minimum: 0 }, kind: { type: "string", description: "changed 改 / added 增 / removed 删。", maxLength: 10, enum: ["changed", "added", "removed"] }, before: { type: "string", description: "旧版文字。", maxLength: 2e4 }, after: { type: "string", description: "新版文字。", maxLength: 2e4 } }, required: ["para", "kind", "before", "after"], additionalProperties: false } }, stats: { type: "object", description: "计数。", properties: { changed: { type: "integer", description: "改。", minimum: 0 }, added: { type: "integer", description: "增。", minimum: 0 }, removed: { type: "integer", description: "删。", minimum: 0 } }, required: ["changed", "added", "removed"], additionalProperties: false }, truncated: { type: "boolean", description: "差异超过 300 段，只列前 300 段。" }, versions: { type: "array", description: "可选的旧版（正文有变化的提交，新的在前，最多 30 个）。", maxItems: 30, items: { type: "object", description: "一版。", properties: { commit: { type: "string", description: "SHA。", maxLength: 64 }, at: { type: "string", description: "时间。", maxLength: 40 }, note: { type: "string", description: "说明。", maxLength: 500 } }, required: ["commit", "at", "note"], additionalProperties: false } } }, required: ["from", "from_at", "from_note", "to", "blocks", "stats", "truncated", "versions"], additionalProperties: false },
    sourcesMatchOutput: { type: "object", description: "#25 本稿对来源：正文段落与来源清单条目的对应。", properties: { rows: { type: "array", description: "对上的段落，最多 300 条。", maxItems: 300, items: { type: "object", description: "一条对应。", properties: { para: { type: "integer", description: "段号。", minimum: 0 }, quote: { type: "string", description: "正文片段。", maxLength: 300 }, source_id: { type: "string", description: "来源编号 s<n>。", maxLength: 20 }, ref: { type: "string", description: "出处一行。", maxLength: 300 }, source_quote: { type: "string", description: "来源原文节选。", maxLength: 300 }, match: { type: "string", description: "number 数字一致 / conflict 数字冲突 / text 原文重合 / used_in 来源记录了段号。", maxLength: 10, enum: ["number", "conflict", "text", "used_in"] }, detail: { type: "string", description: "说明。", maxLength: 300 } }, required: ["para", "quote", "source_id", "ref", "source_quote", "match", "detail"], additionalProperties: false } }, unmatched: { type: "array", description: "正文里找不到对应的来源编号。", maxItems: 300, items: { type: "string", description: "编号。", maxLength: 20 } }, count: { type: "integer", description: "来源清单条数。", minimum: 0 }, problem: { type: "string", description: "sources.yaml 读不出时的说明；正常省略。", maxLength: 300 } }, required: ["rows", "unmatched", "count"], additionalProperties: false },
    ledgerGetOutput: { type: "object", description: "#25 本稿用的数据台账。", properties: { file: { type: "string", description: "相对仓库根的路径。", maxLength: 200 }, path: { type: "string", description: "绝对路径。", maxLength: 1e3 }, items: { type: "array", description: "条目，最多 200 项。", maxItems: 200, items: { type: "object", description: "#25 数据台账一项（仓库根 ledger/<项目>.yaml 的 items[]，设计 §13 建议一）。", properties: { key: { type: "string", description: "名目，正文里据此找数字（如「观展人次」）。", maxLength: 60, minLength: 1 }, value: { type: "string", description: "数值（阿拉伯数字，可带小数）。", maxLength: 40 }, unit: { type: "string", description: "单位，可含万/亿（如「万人次」「万元」）。", maxLength: 20 }, source_ref: { type: "string", description: "出处。", maxLength: 300 }, note: { type: "string", description: "口径说明。", maxLength: 300 }, aliases: { type: "array", description: "别名（正文里的其他叫法），可省略。", maxItems: 10, items: { type: "string", description: "一个。", maxLength: 60 } }, confirmed_at: { type: "string", description: "确认日期，可省略。", maxLength: 40 } }, required: ["key", "value", "unit", "source_ref", "note"], additionalProperties: false } }, exists: { type: "boolean", description: "文件已存在。" }, problem: { type: "string", description: "文件读不出时的说明；正常省略。", maxLength: 300 } }, required: ["file", "path", "items", "exists"], additionalProperties: false },
    ledgerSaveInput: { type: "object", description: "#25 保存台账（整表替换；同名目的条目保留文件里的其他字段）。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, items: { type: "array", description: "条目，最多 200 项。", maxItems: 200, items: { type: "object", description: "#25 数据台账一项（仓库根 ledger/<项目>.yaml 的 items[]，设计 §13 建议一）。", properties: { key: { type: "string", description: "名目，正文里据此找数字（如「观展人次」）。", maxLength: 60, minLength: 1 }, value: { type: "string", description: "数值（阿拉伯数字，可带小数）。", maxLength: 40 }, unit: { type: "string", description: "单位，可含万/亿（如「万人次」「万元」）。", maxLength: 20 }, source_ref: { type: "string", description: "出处。", maxLength: 300 }, note: { type: "string", description: "口径说明。", maxLength: 300 }, aliases: { type: "array", description: "别名（正文里的其他叫法），可省略。", maxItems: 10, items: { type: "string", description: "一个。", maxLength: 60 } }, confirmed_at: { type: "string", description: "确认日期，可省略。", maxLength: 40 } }, required: ["key", "value", "unit", "source_ref", "note"], additionalProperties: false } } }, required: ["id", "items"], additionalProperties: false },
    ledgerSaveOutput: { type: "object", description: "#25 保存结果。", properties: { file: { type: "string", description: "相对仓库根的路径。", maxLength: 200 }, items: { type: "array", description: "保存后的条目。", maxItems: 200, items: { type: "object", description: "#25 数据台账一项（仓库根 ledger/<项目>.yaml 的 items[]，设计 §13 建议一）。", properties: { key: { type: "string", description: "名目，正文里据此找数字（如「观展人次」）。", maxLength: 60, minLength: 1 }, value: { type: "string", description: "数值（阿拉伯数字，可带小数）。", maxLength: 40 }, unit: { type: "string", description: "单位，可含万/亿（如「万人次」「万元」）。", maxLength: 20 }, source_ref: { type: "string", description: "出处。", maxLength: 300 }, note: { type: "string", description: "口径说明。", maxLength: 300 }, aliases: { type: "array", description: "别名（正文里的其他叫法），可省略。", maxItems: 10, items: { type: "string", description: "一个。", maxLength: 60 } }, confirmed_at: { type: "string", description: "确认日期，可省略。", maxLength: 40 } }, required: ["key", "value", "unit", "source_ref", "note"], additionalProperties: false } }, commit: { type: "string", description: "提交 SHA；内容未变为空字符串。", maxLength: 64 } }, required: ["file", "items", "commit"], additionalProperties: false },
    opinionListOutput: { type: "object", description: "#25 本稿的领导意见。", properties: { items: { type: "array", description: "意见，最多 200 条。", maxItems: 200, items: { type: "object", description: "#25 一条领导意见（稿件 review/opinions.yaml，设计 §13 建议二）。候选规则只提案，人点「加入文体规则」才写 preset.yaml。", properties: { id: { type: "string", description: "编号 o1、o2…", maxLength: 20 }, para: { type: "integer", description: "段号；不知道为 0。", minimum: 0 }, before: { type: "string", description: "原文。", maxLength: 2e3 }, after: { type: "string", description: "领导改后。", maxLength: 2e3 }, note: { type: "string", description: "领导的说明或批注。", maxLength: 500 }, created_at: { type: "string", description: "记录时间。", maxLength: 40 }, status: { type: "string", description: "open 待定 / adopted 已加入文体规则 / dismissed 不采纳。", maxLength: 10, enum: ["open", "adopted", "dismissed"] }, candidate: { type: "object", description: "规则候选。", properties: { text: { type: "string", description: "规则文字。", maxLength: 500 }, level: { type: "string", description: "must / should。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "program / model。", maxLength: 10, enum: ["program", "model"] } }, required: ["text", "level", "check"], additionalProperties: false }, dup: { type: "array", description: "与现有规则或其他候选相近的（重复提示），最多 3 条。", maxItems: 3, items: { type: "object", description: "一条。", properties: { rule_id: { type: "string", description: "规则编号或候选编号。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 200 }, score: { type: "number", description: "相似度 0–1。", minimum: 0, maximum: 1 }, preset: { type: "string", description: "来自哪个预设（或「待定候选」）。", maxLength: 40 } }, required: ["rule_id", "text", "score"], additionalProperties: false } }, adopted: { type: "object", description: "加入文体规则后的记录。", properties: { preset: { type: "string", description: "预设 ID。", maxLength: 40 }, rule_id: { type: "string", description: "规则编号。", maxLength: 40 }, commit: { type: "string", description: "preset.yaml 的提交。", maxLength: 64 }, at: { type: "string", description: "时间。", maxLength: 40 } }, required: ["preset", "rule_id", "commit", "at"], additionalProperties: false } }, required: ["id", "para", "before", "after", "note", "created_at", "status", "candidate", "dup"], additionalProperties: false } }, preset: { type: "object", description: "「加入文体规则」写入的预设（本稿文体）。", properties: { id: { type: "string", description: "预设 ID。", maxLength: 40 }, name: { type: "string", description: "名称。", maxLength: 60 } }, required: ["id", "name"], additionalProperties: false }, problem: { type: "string", description: "opinions.yaml 读不出时的说明；正常省略。", maxLength: 300 } }, required: ["items", "preset"], additionalProperties: false },
    opinionAddInput: { type: "object", description: "#25 记一条领导意见。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, before: { type: "string", description: "原文（可从稿纸划选带入）。", maxLength: 2e3 }, after: { type: "string", description: "领导改后（删去填空字符串）。", maxLength: 2e3 }, note: { type: "string", description: "说明，可省略。", maxLength: 500 }, para: { type: "integer", description: "段号，可省略。", minimum: 0 } }, required: ["id", "before", "after"], additionalProperties: false },
    opinionAdoptInput: { type: "object", description: "#25 把意见的规则候选加入文体规则（人确认这一步）。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, opinion_id: { type: "string", description: "意见编号。", maxLength: 20, minLength: 1 }, text: { type: "string", description: "规则文字（可改）；省略用候选。", maxLength: 500 }, level: { type: "string", description: "must / should；省略用候选。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "program / model；省略用候选。", maxLength: 10, enum: ["program", "model"] } }, required: ["id", "opinion_id"], additionalProperties: false },
    opinionIdInput: { type: "object", description: "#25 指定一条意见。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, opinion_id: { type: "string", description: "意见编号。", maxLength: 20, minLength: 1 } }, required: ["id", "opinion_id"], additionalProperties: false },
    opinionOutput: { type: "object", description: "#25 意见操作结果。", properties: { items: { type: "array", description: "操作后的全部意见。", maxItems: 200, items: { type: "object", description: "#25 一条领导意见（稿件 review/opinions.yaml，设计 §13 建议二）。候选规则只提案，人点「加入文体规则」才写 preset.yaml。", properties: { id: { type: "string", description: "编号 o1、o2…", maxLength: 20 }, para: { type: "integer", description: "段号；不知道为 0。", minimum: 0 }, before: { type: "string", description: "原文。", maxLength: 2e3 }, after: { type: "string", description: "领导改后。", maxLength: 2e3 }, note: { type: "string", description: "领导的说明或批注。", maxLength: 500 }, created_at: { type: "string", description: "记录时间。", maxLength: 40 }, status: { type: "string", description: "open 待定 / adopted 已加入文体规则 / dismissed 不采纳。", maxLength: 10, enum: ["open", "adopted", "dismissed"] }, candidate: { type: "object", description: "规则候选。", properties: { text: { type: "string", description: "规则文字。", maxLength: 500 }, level: { type: "string", description: "must / should。", maxLength: 10, enum: ["must", "should"] }, check: { type: "string", description: "program / model。", maxLength: 10, enum: ["program", "model"] } }, required: ["text", "level", "check"], additionalProperties: false }, dup: { type: "array", description: "与现有规则或其他候选相近的（重复提示），最多 3 条。", maxItems: 3, items: { type: "object", description: "一条。", properties: { rule_id: { type: "string", description: "规则编号或候选编号。", maxLength: 40 }, text: { type: "string", description: "规则文字。", maxLength: 200 }, score: { type: "number", description: "相似度 0–1。", minimum: 0, maximum: 1 }, preset: { type: "string", description: "来自哪个预设（或「待定候选」）。", maxLength: 40 } }, required: ["rule_id", "text", "score"], additionalProperties: false } }, adopted: { type: "object", description: "加入文体规则后的记录。", properties: { preset: { type: "string", description: "预设 ID。", maxLength: 40 }, rule_id: { type: "string", description: "规则编号。", maxLength: 40 }, commit: { type: "string", description: "preset.yaml 的提交。", maxLength: 64 }, at: { type: "string", description: "时间。", maxLength: 40 } }, required: ["preset", "rule_id", "commit", "at"], additionalProperties: false } }, required: ["id", "para", "before", "after", "note", "created_at", "status", "candidate", "dup"], additionalProperties: false } }, commit: { type: "string", description: "review/opinions.yaml 的提交。", maxLength: 64 }, rule_id: { type: "string", description: "加入文体规则时的新规则编号；其他操作省略。", maxLength: 40 }, preset_commit: { type: "string", description: "加入文体规则时 preset.yaml 的提交；其他操作省略。", maxLength: 64 } }, required: ["items", "commit"], additionalProperties: false },
    submitReviewInput: { type: "object", description: "submit_review 工具输入：提交一份核实清单（只写 review/，不改稿）。", properties: { doc_id: { type: "string", description: "稿件 ID，必须显式传入。", maxLength: 120, minLength: 1 }, base_hash: { type: "string", description: "get_document 或核实指令给出的 body_hash；正文已变则拒绝。", maxLength: 64, minLength: 1 }, verify_token: { type: "string", description: "#25 核实令牌：「开核实」时生成、只写在核实会话的运行指令里（meta.yaml 只存 SHA-256）；对不上即拒绝，起草会话拿不到。", maxLength: 100, minLength: 1 }, issues: { type: "array", description: "问题，0–100 条；没有问题给空数组。", maxItems: 100, items: { type: "object", description: "一条问题。", properties: { para: { type: "integer", description: "段号（[n]，标题为 0）。", minimum: 0 }, quote: { type: "string", description: "逐字照抄有问题的原文；说不出具体原文可为空字符串。", maxLength: 300 }, issue: { type: "string", description: "问题是什么。", maxLength: 1e3, minLength: 1 }, basis: { type: "string", description: "依据：来源编号与原文、台账名目，或「无出处」。", maxLength: 500 }, severity: { type: "string", description: "high 严重 / medium 一般 / low 提示。", maxLength: 10, enum: ["high", "medium", "low"] } }, required: ["para", "quote", "issue", "severity"], additionalProperties: false } }, summary: { type: "string", description: "一两句小结，可省略。", maxLength: 2e3 }, model: { type: "string", description: "核实所用模型名，可省略。", maxLength: 200 } }, required: ["doc_id", "base_hash", "verify_token", "issues"], additionalProperties: false },
    reviewUpdatedEvent: { type: "object", description: "review.updated 页面消息：核实清单有新的一份。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, round: { type: "integer", description: "第几份。", minimum: 1 }, count: { type: "integer", description: "问题条数。", minimum: 0 } }, required: ["doc_id", "round", "count"], additionalProperties: false },
    envInfo: {
      type: "object",
      description: "插件后端运行环境自检（第 0 期 V5；#58 起报实际探测到的导出 Python、转换器与字体）。",
      properties: {
        node: { type: "string", description: "process.version。", maxLength: 40 },
        sqlite: { type: "string", description: "node:sqlite 自检结果：ok:<sqlite 版本>/fts5 或 error:<原因>。", maxLength: 500 },
        python3: { type: "string", description: "#58 起为导出实际使用的解释器：<路径>（Python <版本>，<来源>）；一个都不可用时 error:<已检查的候选及各自原因>。", maxLength: 500 },
        python_docx: { type: "string", description: "#58 起为该解释器的出件依赖：ok:python-docx <版本>；PyYAML <版本>，或 error:<各候选缺什么>。", maxLength: 500 },
        anydoc: { type: "string", description: "anydoc --version 输出；没装时 error:未安装（可选）。#58 起 anydoc 只是 pdf/doc 的可选工具与内置解析失败时的兜底。", maxLength: 500 },
        git: { type: "string", description: "git --version 输出或 error:<原因>。", maxLength: 500 },
        root: { type: "string", description: "稿件仓库根目录。", maxLength: 1e3 },
        platform: { type: "string", description: "#58 宿主进程的 process.platform（darwin / win32 / linux…），安装指引按它给命令。", maxLength: 20 },
        export_python: {
          type: "object",
          description: "#58 出件 Python 探测结果（与 export.docx 同一套候选顺序，env.info 每次现探、不用缓存）。",
          properties: {
            ok: { type: "boolean", description: "有没有可用的解释器（≥3.9 且 import docx、yaml 都成功）。" },
            path: { type: "string", description: "选中的解释器路径；没有时为空字符串。", maxLength: 500 },
            source: { type: "string", description: "选中者的来源：插件配置 / 环境变量 GONGWEN_PYTHON / 插件数据目录 venv / PATH python3 / PATH python / 系统 Python / Homebrew / /usr/local / Windows 安装目录；没有时为空字符串。", maxLength: 60 },
            version: { type: "string", description: "选中者的 Python 版本；没有时为空字符串。", maxLength: 40 },
            docx: { type: "string", description: "选中者的 python-docx 版本；没有时为空字符串。", maxLength: 40 },
            yaml: { type: "string", description: "选中者的 PyYAML 版本；没有时为空字符串。", maxLength: 40 },
            candidates: {
              type: "array",
              description: "按优先级逐个候选的结论（最多 12 个）。",
              maxItems: 12,
              items: {
                type: "object",
                description: "一个候选。",
                properties: {
                  path: { type: "string", description: "解释器路径；该位置没有解释器时为要找的名字或路径。", maxLength: 500 },
                  source: { type: "string", description: "来源（同 export_python.source 的取值）。", maxLength: 60 },
                  ok: { type: "boolean", description: "是否可用于出件。" },
                  note: { type: "string", description: "可用时为「Python <版本>」，否则为原因（缺 python-docx、PyYAML / 没有这个解释器 / 探测超时…）。", maxLength: 200 }
                },
                required: ["path", "source", "ok", "note"],
                additionalProperties: false
              }
            }
          },
          required: ["ok", "path", "source", "version", "docx", "yaml", "candidates"],
          additionalProperties: false
        },
        converters: {
          type: "array",
          description: "#58 文档转换：第一行是内置格式（不需要安装），其后 .pdf、.doc 各一行（第一个可用的外部工具）。",
          maxItems: 5,
          items: {
            type: "object",
            description: "一类格式。",
            properties: {
              formats: { type: "string", description: "扩展名，空格分隔，如「.pdf」。", maxLength: 200 },
              via: { type: "string", description: "实际会用的转换方式：内置（无需安装）/ anydoc / pdftotext / Python（fitz / pdfplumber / pypdf）/ textutil / antiword / catdoc / LibreOffice；不可用时为空字符串。", maxLength: 60 },
              ok: { type: "boolean", description: "这类格式现在能不能转。" }
            },
            required: ["formats", "via", "ok"],
            additionalProperties: false
          }
        },
        fonts: {
          type: "object",
          description: "#58 本机公文字体（scripts/export/fonts.py：fc-list ∪ 扫描系统字体目录 ∪ Windows 注册表）。只报告，不改正式件字体名。",
          properties: {
            checked: { type: "boolean", description: "是否检测成功；没有导出 Python 或本机无法检测时为 false。" },
            method: { type: "string", description: "检测方式，如「fc-list + 扫描字体目录（428 个文件）」；未检测时为空字符串。", maxLength: 200 },
            installed: { type: "array", description: "版式字体里本机已装的。", maxItems: 20, items: { type: "string", description: "字体名。", maxLength: 80 } },
            missing: {
              type: "array",
              description: "版式字体里本机没装的。",
              maxItems: 20,
              items: {
                type: "object",
                description: "一个缺失字体。",
                properties: {
                  name: { type: "string", description: "版式规定的字体名（正式件照写这个）。", maxLength: 80 },
                  preview: { type: "string", description: "本机可用的预览替代字体（layout.yaml font_fallback 候选里第一个已装的）；没有可用替代时省略。", maxLength: 80 }
                },
                required: ["name"],
                additionalProperties: false
              }
            },
            note: { type: "string", description: "未检测的原因；检测成功时省略。", maxLength: 300 }
          },
          required: ["checked", "method", "installed", "missing"],
          additionalProperties: false
        },
        install_hint: { type: "string", description: "#58 缺东西时的中文安装 / 处理指引（导出 Python、pdf/doc 转换工具、公文字体，按平台给命令），多段以空行分隔；什么都不缺时省略。", maxLength: 4e3 }
      },
      required: ["node", "sqlite", "python3", "python_docx", "anydoc", "git", "root", "platform", "export_python", "converters", "fonts"],
      additionalProperties: false
    },
    getDocumentInput: {
      type: "object",
      description: "get_document 工具输入。",
      properties: {
        doc_id: { type: "string", description: "稿件 ID，必须显式传入，取自本次运行指令。", minLength: 1, maxLength: 120 }
      },
      required: ["doc_id"],
      additionalProperties: false
    },
    proposeChangesInput: {
      type: "object",
      description: "propose_changes 工具输入：对正文提出修改，不直接改稿。",
      properties: {
        doc_id: { type: "string", description: "稿件 ID，必须显式传入。", minLength: 1, maxLength: 120 },
        base_hash: { type: "string", description: "get_document 返回的 body_hash；正文已变则返回 stale_base。", minLength: 1, maxLength: 64 },
        items: { type: "array", description: "修改条目，1–50 条。", maxItems: 50, items: { type: "object", description: "一条修改。", properties: {
          para: { type: "integer", description: "原文所在段号（get_document 的 [n]），追加填 0。", minimum: 0 },
          quote: { type: "string", description: "要替换的原文片段，须与正文逐字一致；空字符串表示在文末追加。", maxLength: 2e4 },
          after: { type: "string", description: "修改后的文本；删除填空字符串。", maxLength: 1e5 },
          reason: { type: "string", description: "修改理由，一句话。", maxLength: 2e3 },
          basis: { type: "string", description: "依据，可省略。", maxLength: 500 }
        }, required: ["para", "quote", "after", "reason"], additionalProperties: false } },
        model: { type: "string", description: "提出修改的模型名，可省略；写入修改记录供统计采纳率。", maxLength: 200 }
      },
      required: ["doc_id", "base_hash", "items"],
      additionalProperties: false
    },
    searchLocalInput: {
      type: "object",
      description: "search_local 工具输入：在稿件仓库的正文里做全文查找。",
      properties: {
        query: { type: "string", description: "查找词，1–100 字符。", minLength: 1, maxLength: 100 },
        limit: { type: "integer", description: "最多返回条数，默认 10，上限 50。", minimum: 1, maximum: 50 }
      },
      required: ["query"],
      additionalProperties: false
    },
    toolResult: {
      type: "object",
      description: "宿主 ToolResult：失败返回 ok=false 与明确的 error 代码，不返回假成功。",
      properties: {
        ok: { type: "boolean", description: "是否成功。" },
        content: { type: "string", description: "文本结果。宿主既把它显示在用户的工具卡片里、又只把它交给助手（error/data 助手看不到），所以只写给人看的话；propose_changes 的未提交拒绝以固定标记【…修改未提交】开头，运行指令按标记识别。", maxLength: 7e5 },
        data: { type: "object", description: "结构化结果，字段随工具而定。", properties: {}, additionalProperties: true, required: [] },
        error: { type: "string", description: "失败代码：not_found、stage_forbidden、role_forbidden、stale_base、anchor_not_found、anchor_ambiguous、session_mismatch、invalid_input。propose_changes 的 stage_forbidden 在 data.stage 给出阶段；定稿时 data.next=fork（出路是另起新稿，没有解冻）。宿主当前不把 error/data 交给助手，助手按 content 开头的标记识别。", maxLength: 200 }
      },
      required: ["ok", "content"],
      additionalProperties: false
    },
    changesAddedEvent: {
      type: "object",
      description: "changes.added 页面消息：助手提交了一轮修改。",
      properties: {
        doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 },
        round: { type: "integer", description: "新轮次。", minimum: 1 },
        count: { type: "integer", description: "条目数。", minimum: 0 }
      },
      required: ["doc_id", "round", "count"],
      additionalProperties: false
    },
    docUpdatedEvent: {
      type: "object",
      description: "doc.updated 页面消息：正文或阶段已变。",
      properties: {
        doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 },
        body_hash: { type: "string", description: "最新正文哈希。", maxLength: 64 },
        reason: { type: "string", description: "变化原因：create（新建）、save（人保存）、stage（改阶段）、freeze（定稿）、accept（接受修改）、reject（拒绝修改）、fork（另起新稿，doc_id 为新稿）、archive（归档，#26）、rename（改标题，#28）、delete（删除稿件，#54：body_hash 为空串，开着这篇的页面回空态）。", enum: ["create", "save", "stage", "freeze", "accept", "reject", "fork", "archive", "rename", "delete"], maxLength: 20 }
      },
      required: ["doc_id", "body_hash", "reason"],
      additionalProperties: false
    },
    taskDoneEvent: { type: "object", description: "task.done 页面消息：后台任务（导入、出件或范文入库）结束。", properties: { task: { type: "string", description: "任务号。", maxLength: 64 }, state: { type: "string", description: "done 或 failed。", enum: ["done", "failed"] }, doc_id: { type: "string", description: "导入：产生的稿件 ID，失败为空字符串；出件：所出稿件 ID。", maxLength: 120 }, error: { type: "string", description: "失败原因，成功为空字符串。", maxLength: 2e3 }, kind: { type: "string", description: "#20 任务类型：export 出件；#23 samples 范文入库；#24 reindex 重建本地索引；#25 check 自动校验；导入省略。", enum: ["import", "export", "samples", "reindex", "check"] } }, required: ["task", "state", "doc_id", "error"], additionalProperties: false },
    materialEntry: { type: "object", description: "#24 资料块里的一条命中（每条都带来源类型与出处）。", properties: { type: { type: "string", description: "来源类型：doc 本稿资料、local 本地文件库、zzk MCP 知识库（含 wiki 与 #59 通用 MCP；键名沿用历史的 zzk）、http HTTP 知识库（#59）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题：MCP / HTTP 知识库为文档标题或 wiki 页面名；本地与本稿资料省略。", maxLength: 300 }, path: { type: "string", description: "路径：本地文件库为文件路径（家目录写作 ~）；本稿资料为相对稿件目录的 origin/… 或 assets/…；MCP 知识库省略。", maxLength: 1e3 }, locator: { type: "string", description: "定位：本地与本稿资料「第 n 行（第 k 段）」；MCP 知识库「第 n 块」；wiki「wiki:<slug>」。", maxLength: 200 }, quote: { type: "string", description: "命中处节选（最多 300 字）。", maxLength: 300 }, mode: { type: "string", description: "检索方式：fts（FTS5 trigram）、like（两字词）、fts+like、grep（本稿逐行）、hybrid/semantic/keyword（MCP 知识库）、wiki、mcp（#59 通用 MCP 工具）、dify/ragflow/fastgpt/custom（#59 HTTP 知识库）。", maxLength: 40 }, heading: { type: "string", description: "本地文件里命中段所在的最近一级标题；没有省略。", maxLength: 120 }, source_id: { type: "string", description: "来自哪个数据源（sources.yaml 的 id）。", maxLength: 40 } }, required: ["type", "locator", "quote", "mode"], additionalProperties: false },
    sourceRecord: { type: "object", description: "#24 稿件目录 sources.yaml 的一条（本稿起草/润色运行实际带入过的资料；按 type+path(或 title)+locator 去重，只追加）。", properties: { id: { type: "string", description: "编号 s1、s2…，按追加顺序。", maxLength: 20 }, type: { type: "string", description: "来源类型（同 source）（#59 新增 http：HTTP 知识库）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, source: { type: "string", description: "来源类型，设计 §3.4 字段名；写作说明（scripts/export/notes.py）按它分类。与 type 相同（#59 新增 http：HTTP 知识库）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题（MCP 知识库文档 / wiki 页面）；没有省略。", maxLength: 300 }, path: { type: "string", description: "路径（本地文件或本稿资料）；没有省略。", maxLength: 1e3 }, ref: { type: "string", description: "出处一行：路径或标题 · 定位；写作说明「出处」列。", maxLength: 1e3 }, locator: { type: "string", description: "定位（行 / 段 / 块 / wiki slug）。", maxLength: 200 }, quote: { type: "string", description: "带入时的节选；写作说明「引文」列。没有省略。", maxLength: 300 }, mode: { type: "string", description: "检索方式。", maxLength: 40 }, source_id: { type: "string", description: "数据源 ID；没有省略。", maxLength: 40 }, fetched_at: { type: "string", description: "第一次带入的时间（ISO 8601，UTC）。", maxLength: 40 }, layer: { type: "string", description: "分层：检索到的原文片段固定为 fact（原话）。", enum: ["fact"] } }, required: ["id", "type", "source", "ref", "locator", "mode", "fetched_at", "layer"], additionalProperties: false },
    sourceRow: { type: "object", description: "#24 数据源登记的一项（sources.yaml 一条的已知字段；顺序即优先级）。", properties: { id: { type: "string", description: "数据源 ID：小写字母、数字、连字符，1–40 位。", minLength: 1, maxLength: 40 }, type: { type: "string", description: "类型：folder-of-doc 本稿资料、fts 本地文件库、mcp MCP 知识库、http-kb HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、preset-samples 范文、host-tool 联网（本期只登记）。", enum: ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"] }, name: { type: "string", description: "显示名称。", minLength: 1, maxLength: 40 }, enabled: { type: "boolean", description: "是否参与检索；本稿资料总是启用。" }, roots: { type: "array", description: "fts：根目录（可写 ~/…）。", maxItems: 10, items: { type: "string", description: "一个根目录。", maxLength: 500 } }, include: { type: "array", description: "fts：包含的文件通配（只认 ** / * / ?），省略为 **/*.md。#59 起可含 .docx .xlsx .pptx .odt .rtf .txt .csv（内置抽取）及 .pdf .doc（本机有工具时）。", maxItems: 12, items: { type: "string", description: "一条通配。", maxLength: 200 } }, url: { type: "string", description: "mcp：端点地址；http-kb：服务地址（三家模板填服务根地址，custom 填完整检索接口地址，可含 {{query}} 占位）。都只认 http/https，允许内网自部署；空字符串为未配置。令牌 / API Key 不在这里。", maxLength: 500 }, mode: { type: "string", description: "mcp：search_knowledge 的检索模式。", enum: ["hybrid", "semantic", "keyword"] }, wiki: { type: "boolean", description: "mcp：起草前是否同时查 wiki（wiki_search）。" }, exclude: { type: "array", description: "#26 排除规则（通配 ** / * / ?）：本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配，命中任一条即不取。sources.yaml 没写这个键时为建议值；写成空列表＝不排除。", maxItems: 30, items: { type: "string", description: "一条通配。", maxLength: 200 } }, mcp_preset: { type: "string", description: "#59 mcp：接法。weknora（缺省，8 个只读工具白名单；老登记没有这个键都读作它）| generic（任意 MCP 端点，只调绑定的一个只读检索工具）。", enum: ["weknora", "generic"] }, tool_name: { type: "string", description: "#59 mcp generic：绑定的只读检索工具名（source.mcp_discover 探测后选定；未绑定为空字符串，检索时跳过）。", maxLength: 128 }, query_param: { type: "string", description: "#59 mcp generic：检索词放进工具参数的哪个键，缺省 query。", maxLength: 64 }, limit_param: { type: "string", description: "#59 mcp generic：条数放进哪个键；空字符串为不传条数。", maxLength: 64 }, extra_args: { type: "object", description: '#59 mcp generic：每次调用都带上的固定参数（键值表，JSON 不超过 2000 字；如 {"knowledge_base_id": "kb1"}）。', properties: {}, required: [], additionalProperties: true }, provider: { type: "string", description: "#59 http-kb：服务类型。dify | ragflow | fastgpt（三家开箱模板）| custom（通用 REST：自定义地址 / 请求头 / Body 模板与结果路径）。", enum: ["dify", "ragflow", "fastgpt", "custom"] }, dataset_ids: { type: "array", description: "#59 http-kb：知识库 ID（Dify 数据集 ID、RAGFlow dataset_ids、FastGPT datasetId）；三家模板启用前至少一个；custom 里可用 {{dataset_id}} / {{dataset_ids}} 占位。", maxItems: 10, items: { type: "string", description: "一个知识库 ID。", maxLength: 200 } }, top_k: { type: "integer", description: "#59 http-kb：每次最多取几条（1–20，缺省 6；起草资料块最多带 6 条）。", minimum: 1, maximum: 20 }, method: { type: "string", description: "#59 http-kb custom：请求方法，缺省 POST。", enum: ["GET", "POST"] }, headers: { type: "object", description: "#59 http-kb custom：额外请求头（键值表，最多 10 个）。Authorization / Cookie / X-API-Key 等敏感头只能写 {{api_key}} 占位，写明文即判为问题并丢弃；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。", properties: {}, required: [], additionalProperties: true }, body_template: { type: "string", description: '#59 http-kb custom：POST 的 JSON Body 模板；字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按本次检索替换（整串恰为 "{{top_k}}" / "{{dataset_ids}}" 时换成数字 / 列表）。缺省 {"query": "{{query}}", "top_k": "{{top_k}}"}。', maxLength: 4e3 }, result_path: { type: "string", description: "#59 http-kb custom：响应 JSON 里结果列表的取值路径（如 data.records、items[0].hits；空字符串为响应本身就是列表），缺省 results。", maxLength: 200 }, title_field: { type: "string", description: "#59 http-kb custom：每条结果里标题的取值路径，缺省 title。", maxLength: 200 }, content_field: { type: "string", description: "#59 http-kb custom：每条结果里正文的取值路径（取不到的条目跳过），缺省 content。", maxLength: 200 }, score_field: { type: "string", description: "#59 http-kb custom：每条结果里分数的取值路径（用于多条排序），缺省 score。", maxLength: 200 } }, required: ["id", "type", "name", "enabled"], additionalProperties: false },
    sourceSaveInput: { type: "object", description: "#24 保存数据源登记（整表，顺序即优先级）与令牌。", properties: { sources: { type: "array", description: "全部数据源（顺序即优先级）。", maxItems: 20, items: { type: "object", description: "#24 数据源登记的一项（sources.yaml 一条的已知字段；顺序即优先级）。", properties: { id: { type: "string", description: "数据源 ID：小写字母、数字、连字符，1–40 位。", minLength: 1, maxLength: 40 }, type: { type: "string", description: "类型：folder-of-doc 本稿资料、fts 本地文件库、mcp MCP 知识库、http-kb HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、preset-samples 范文、host-tool 联网（本期只登记）。", enum: ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"] }, name: { type: "string", description: "显示名称。", minLength: 1, maxLength: 40 }, enabled: { type: "boolean", description: "是否参与检索；本稿资料总是启用。" }, roots: { type: "array", description: "fts：根目录（可写 ~/…）。", maxItems: 10, items: { type: "string", description: "一个根目录。", maxLength: 500 } }, include: { type: "array", description: "fts：包含的文件通配（只认 ** / * / ?），省略为 **/*.md。#59 起可含 .docx .xlsx .pptx .odt .rtf .txt .csv（内置抽取）及 .pdf .doc（本机有工具时）。", maxItems: 12, items: { type: "string", description: "一条通配。", maxLength: 200 } }, url: { type: "string", description: "mcp：端点地址；http-kb：服务地址（三家模板填服务根地址，custom 填完整检索接口地址，可含 {{query}} 占位）。都只认 http/https，允许内网自部署；空字符串为未配置。令牌 / API Key 不在这里。", maxLength: 500 }, mode: { type: "string", description: "mcp：search_knowledge 的检索模式。", enum: ["hybrid", "semantic", "keyword"] }, wiki: { type: "boolean", description: "mcp：起草前是否同时查 wiki（wiki_search）。" }, exclude: { type: "array", description: "#26 排除规则（通配 ** / * / ?）：本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配，命中任一条即不取。sources.yaml 没写这个键时为建议值；写成空列表＝不排除。", maxItems: 30, items: { type: "string", description: "一条通配。", maxLength: 200 } }, mcp_preset: { type: "string", description: "#59 mcp：接法。weknora（缺省，8 个只读工具白名单；老登记没有这个键都读作它）| generic（任意 MCP 端点，只调绑定的一个只读检索工具）。", enum: ["weknora", "generic"] }, tool_name: { type: "string", description: "#59 mcp generic：绑定的只读检索工具名（source.mcp_discover 探测后选定；未绑定为空字符串，检索时跳过）。", maxLength: 128 }, query_param: { type: "string", description: "#59 mcp generic：检索词放进工具参数的哪个键，缺省 query。", maxLength: 64 }, limit_param: { type: "string", description: "#59 mcp generic：条数放进哪个键；空字符串为不传条数。", maxLength: 64 }, extra_args: { type: "object", description: '#59 mcp generic：每次调用都带上的固定参数（键值表，JSON 不超过 2000 字；如 {"knowledge_base_id": "kb1"}）。', properties: {}, required: [], additionalProperties: true }, provider: { type: "string", description: "#59 http-kb：服务类型。dify | ragflow | fastgpt（三家开箱模板）| custom（通用 REST：自定义地址 / 请求头 / Body 模板与结果路径）。", enum: ["dify", "ragflow", "fastgpt", "custom"] }, dataset_ids: { type: "array", description: "#59 http-kb：知识库 ID（Dify 数据集 ID、RAGFlow dataset_ids、FastGPT datasetId）；三家模板启用前至少一个；custom 里可用 {{dataset_id}} / {{dataset_ids}} 占位。", maxItems: 10, items: { type: "string", description: "一个知识库 ID。", maxLength: 200 } }, top_k: { type: "integer", description: "#59 http-kb：每次最多取几条（1–20，缺省 6；起草资料块最多带 6 条）。", minimum: 1, maximum: 20 }, method: { type: "string", description: "#59 http-kb custom：请求方法，缺省 POST。", enum: ["GET", "POST"] }, headers: { type: "object", description: "#59 http-kb custom：额外请求头（键值表，最多 10 个）。Authorization / Cookie / X-API-Key 等敏感头只能写 {{api_key}} 占位，写明文即判为问题并丢弃；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。", properties: {}, required: [], additionalProperties: true }, body_template: { type: "string", description: '#59 http-kb custom：POST 的 JSON Body 模板；字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按本次检索替换（整串恰为 "{{top_k}}" / "{{dataset_ids}}" 时换成数字 / 列表）。缺省 {"query": "{{query}}", "top_k": "{{top_k}}"}。', maxLength: 4e3 }, result_path: { type: "string", description: "#59 http-kb custom：响应 JSON 里结果列表的取值路径（如 data.records、items[0].hits；空字符串为响应本身就是列表），缺省 results。", maxLength: 200 }, title_field: { type: "string", description: "#59 http-kb custom：每条结果里标题的取值路径，缺省 title。", maxLength: 200 }, content_field: { type: "string", description: "#59 http-kb custom：每条结果里正文的取值路径（取不到的条目跳过），缺省 content。", maxLength: 200 }, score_field: { type: "string", description: "#59 http-kb custom：每条结果里分数的取值路径（用于多条排序），缺省 score。", maxLength: 200 } }, required: ["id", "type", "name", "enabled"], additionalProperties: false } }, tokens: { type: "array", description: "要写入的令牌 / API Key（只写进插件私有目录，永不回传）；只接受登记里的 mcp 与 http-kb 数据源。", maxItems: 10, items: { type: "object", description: "一个数据源的令牌。", properties: { id: { type: "string", description: "MCP 数据源或 HTTP 知识库的 ID。", minLength: 1, maxLength: 40 }, token: { type: "string", description: "令牌或 API Key 原文。", minLength: 1, maxLength: 2e3 } }, required: ["id", "token"], additionalProperties: false } }, clear_tokens: { type: "array", description: "要清除令牌的数据源 ID。", maxItems: 10, items: { type: "string", description: "数据源 ID。", maxLength: 40 } } }, required: ["sources"], additionalProperties: false },
    sourceView: { type: "object", description: "#24 设置页里的一个数据源（登记 + 现状）。", properties: { id: { type: "string", description: "数据源 ID：小写字母、数字、连字符，1–40 位。", minLength: 1, maxLength: 40 }, type: { type: "string", description: "类型：folder-of-doc 本稿资料、fts 本地文件库、mcp MCP 知识库、http-kb HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、preset-samples 范文、host-tool 联网（本期只登记）。", enum: ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"] }, name: { type: "string", description: "显示名称。", minLength: 1, maxLength: 40 }, enabled: { type: "boolean", description: "是否参与检索；本稿资料总是启用。" }, roots: { type: "array", description: "fts：根目录（可写 ~/…）。", maxItems: 10, items: { type: "string", description: "一个根目录。", maxLength: 500 } }, include: { type: "array", description: "fts：包含的文件通配（只认 ** / * / ?），省略为 **/*.md。#59 起可含 .docx .xlsx .pptx .odt .rtf .txt .csv（内置抽取）及 .pdf .doc（本机有工具时）。", maxItems: 12, items: { type: "string", description: "一条通配。", maxLength: 200 } }, url: { type: "string", description: "mcp：端点地址；http-kb：服务地址（三家模板填服务根地址，custom 填完整检索接口地址，可含 {{query}} 占位）。都只认 http/https，允许内网自部署；空字符串为未配置。令牌 / API Key 不在这里。", maxLength: 500 }, mode: { type: "string", description: "mcp：search_knowledge 的检索模式。", enum: ["hybrid", "semantic", "keyword"] }, wiki: { type: "boolean", description: "mcp：起草前是否同时查 wiki（wiki_search）。" }, roots_status: { type: "array", description: "fts：每个根目录是否存在、能索引到多少个文件。", maxItems: 10, items: { type: "object", description: "一个根目录的状态。", properties: { root: { type: "string", description: "根目录（原样）。", maxLength: 500 }, exists: { type: "boolean", description: "文件夹是否存在。" }, count: { type: "integer", description: "include 命中的文件数。", minimum: 0 }, reason: { type: "string", description: "不存在时的中文原因。", maxLength: 600 } }, required: ["root", "exists", "count"], additionalProperties: false } }, index: { type: "object", description: "fts：本地索引现状。", properties: { files: { type: "integer", description: "已索引文件数。", minimum: 0 }, segs: { type: "integer", description: "已索引段数。", minimum: 0 }, built_at: { type: "string", description: "上次建索引时间（ISO 8601）；从未建为空字符串。", maxLength: 40 }, running: { type: "boolean", description: "正在重建。" }, error: { type: "string", description: "索引库读不出时的中文原因（原文只进插件日志）；正常时省略。", maxLength: 300 } }, required: ["files", "segs", "built_at", "running"], additionalProperties: false }, token_set: { type: "boolean", description: "mcp / http-kb：令牌或 API Key 是否已配置（只给这个布尔，不回传原文）。" }, exclude: { type: "array", description: "#26 排除规则（通配 ** / * / ?）：本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配，命中任一条即不取。sources.yaml 没写这个键时为建议值；写成空列表＝不排除。", maxItems: 30, items: { type: "string", description: "一条通配。", maxLength: 200 } }, mcp_preset: { type: "string", description: "#59 mcp：接法。weknora（缺省，8 个只读工具白名单；老登记没有这个键都读作它）| generic（任意 MCP 端点，只调绑定的一个只读检索工具）。", enum: ["weknora", "generic"] }, tool_name: { type: "string", description: "#59 mcp generic：绑定的只读检索工具名（source.mcp_discover 探测后选定；未绑定为空字符串，检索时跳过）。", maxLength: 128 }, query_param: { type: "string", description: "#59 mcp generic：检索词放进工具参数的哪个键，缺省 query。", maxLength: 64 }, limit_param: { type: "string", description: "#59 mcp generic：条数放进哪个键；空字符串为不传条数。", maxLength: 64 }, extra_args: { type: "object", description: '#59 mcp generic：每次调用都带上的固定参数（键值表，JSON 不超过 2000 字；如 {"knowledge_base_id": "kb1"}）。', properties: {}, required: [], additionalProperties: true }, provider: { type: "string", description: "#59 http-kb：服务类型。dify | ragflow | fastgpt（三家开箱模板）| custom（通用 REST：自定义地址 / 请求头 / Body 模板与结果路径）。", enum: ["dify", "ragflow", "fastgpt", "custom"] }, dataset_ids: { type: "array", description: "#59 http-kb：知识库 ID（Dify 数据集 ID、RAGFlow dataset_ids、FastGPT datasetId）；三家模板启用前至少一个；custom 里可用 {{dataset_id}} / {{dataset_ids}} 占位。", maxItems: 10, items: { type: "string", description: "一个知识库 ID。", maxLength: 200 } }, top_k: { type: "integer", description: "#59 http-kb：每次最多取几条（1–20，缺省 6；起草资料块最多带 6 条）。", minimum: 1, maximum: 20 }, method: { type: "string", description: "#59 http-kb custom：请求方法，缺省 POST。", enum: ["GET", "POST"] }, headers: { type: "object", description: "#59 http-kb custom：额外请求头（键值表，最多 10 个）。Authorization / Cookie / X-API-Key 等敏感头只能写 {{api_key}} 占位，写明文即判为问题并丢弃；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。", properties: {}, required: [], additionalProperties: true }, body_template: { type: "string", description: '#59 http-kb custom：POST 的 JSON Body 模板；字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按本次检索替换（整串恰为 "{{top_k}}" / "{{dataset_ids}}" 时换成数字 / 列表）。缺省 {"query": "{{query}}", "top_k": "{{top_k}}"}。', maxLength: 4e3 }, result_path: { type: "string", description: "#59 http-kb custom：响应 JSON 里结果列表的取值路径（如 data.records、items[0].hits；空字符串为响应本身就是列表），缺省 results。", maxLength: 200 }, title_field: { type: "string", description: "#59 http-kb custom：每条结果里标题的取值路径，缺省 title。", maxLength: 200 }, content_field: { type: "string", description: "#59 http-kb custom：每条结果里正文的取值路径（取不到的条目跳过），缺省 content。", maxLength: 200 }, score_field: { type: "string", description: "#59 http-kb custom：每条结果里分数的取值路径（用于多条排序），缺省 score。", maxLength: 200 } }, required: ["id", "type", "name", "enabled"], additionalProperties: false },
    sourceListOutput: { type: "object", description: "#24 数据源登记与现状。", properties: { sources: { type: "array", description: "按优先级排列的数据源。", maxItems: 20, items: { type: "object", description: "#24 设置页里的一个数据源（登记 + 现状）。", properties: { id: { type: "string", description: "数据源 ID：小写字母、数字、连字符，1–40 位。", minLength: 1, maxLength: 40 }, type: { type: "string", description: "类型：folder-of-doc 本稿资料、fts 本地文件库、mcp MCP 知识库、http-kb HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、preset-samples 范文、host-tool 联网（本期只登记）。", enum: ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"] }, name: { type: "string", description: "显示名称。", minLength: 1, maxLength: 40 }, enabled: { type: "boolean", description: "是否参与检索；本稿资料总是启用。" }, roots: { type: "array", description: "fts：根目录（可写 ~/…）。", maxItems: 10, items: { type: "string", description: "一个根目录。", maxLength: 500 } }, include: { type: "array", description: "fts：包含的文件通配（只认 ** / * / ?），省略为 **/*.md。#59 起可含 .docx .xlsx .pptx .odt .rtf .txt .csv（内置抽取）及 .pdf .doc（本机有工具时）。", maxItems: 12, items: { type: "string", description: "一条通配。", maxLength: 200 } }, url: { type: "string", description: "mcp：端点地址；http-kb：服务地址（三家模板填服务根地址，custom 填完整检索接口地址，可含 {{query}} 占位）。都只认 http/https，允许内网自部署；空字符串为未配置。令牌 / API Key 不在这里。", maxLength: 500 }, mode: { type: "string", description: "mcp：search_knowledge 的检索模式。", enum: ["hybrid", "semantic", "keyword"] }, wiki: { type: "boolean", description: "mcp：起草前是否同时查 wiki（wiki_search）。" }, roots_status: { type: "array", description: "fts：每个根目录是否存在、能索引到多少个文件。", maxItems: 10, items: { type: "object", description: "一个根目录的状态。", properties: { root: { type: "string", description: "根目录（原样）。", maxLength: 500 }, exists: { type: "boolean", description: "文件夹是否存在。" }, count: { type: "integer", description: "include 命中的文件数。", minimum: 0 }, reason: { type: "string", description: "不存在时的中文原因。", maxLength: 600 } }, required: ["root", "exists", "count"], additionalProperties: false } }, index: { type: "object", description: "fts：本地索引现状。", properties: { files: { type: "integer", description: "已索引文件数。", minimum: 0 }, segs: { type: "integer", description: "已索引段数。", minimum: 0 }, built_at: { type: "string", description: "上次建索引时间（ISO 8601）；从未建为空字符串。", maxLength: 40 }, running: { type: "boolean", description: "正在重建。" }, error: { type: "string", description: "索引库读不出时的中文原因（原文只进插件日志）；正常时省略。", maxLength: 300 } }, required: ["files", "segs", "built_at", "running"], additionalProperties: false }, token_set: { type: "boolean", description: "mcp / http-kb：令牌或 API Key 是否已配置（只给这个布尔，不回传原文）。" }, exclude: { type: "array", description: "#26 排除规则（通配 ** / * / ?）：本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配，命中任一条即不取。sources.yaml 没写这个键时为建议值；写成空列表＝不排除。", maxItems: 30, items: { type: "string", description: "一条通配。", maxLength: 200 } }, mcp_preset: { type: "string", description: "#59 mcp：接法。weknora（缺省，8 个只读工具白名单；老登记没有这个键都读作它）| generic（任意 MCP 端点，只调绑定的一个只读检索工具）。", enum: ["weknora", "generic"] }, tool_name: { type: "string", description: "#59 mcp generic：绑定的只读检索工具名（source.mcp_discover 探测后选定；未绑定为空字符串，检索时跳过）。", maxLength: 128 }, query_param: { type: "string", description: "#59 mcp generic：检索词放进工具参数的哪个键，缺省 query。", maxLength: 64 }, limit_param: { type: "string", description: "#59 mcp generic：条数放进哪个键；空字符串为不传条数。", maxLength: 64 }, extra_args: { type: "object", description: '#59 mcp generic：每次调用都带上的固定参数（键值表，JSON 不超过 2000 字；如 {"knowledge_base_id": "kb1"}）。', properties: {}, required: [], additionalProperties: true }, provider: { type: "string", description: "#59 http-kb：服务类型。dify | ragflow | fastgpt（三家开箱模板）| custom（通用 REST：自定义地址 / 请求头 / Body 模板与结果路径）。", enum: ["dify", "ragflow", "fastgpt", "custom"] }, dataset_ids: { type: "array", description: "#59 http-kb：知识库 ID（Dify 数据集 ID、RAGFlow dataset_ids、FastGPT datasetId）；三家模板启用前至少一个；custom 里可用 {{dataset_id}} / {{dataset_ids}} 占位。", maxItems: 10, items: { type: "string", description: "一个知识库 ID。", maxLength: 200 } }, top_k: { type: "integer", description: "#59 http-kb：每次最多取几条（1–20，缺省 6；起草资料块最多带 6 条）。", minimum: 1, maximum: 20 }, method: { type: "string", description: "#59 http-kb custom：请求方法，缺省 POST。", enum: ["GET", "POST"] }, headers: { type: "object", description: "#59 http-kb custom：额外请求头（键值表，最多 10 个）。Authorization / Cookie / X-API-Key 等敏感头只能写 {{api_key}} 占位，写明文即判为问题并丢弃；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。", properties: {}, required: [], additionalProperties: true }, body_template: { type: "string", description: '#59 http-kb custom：POST 的 JSON Body 模板；字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按本次检索替换（整串恰为 "{{top_k}}" / "{{dataset_ids}}" 时换成数字 / 列表）。缺省 {"query": "{{query}}", "top_k": "{{top_k}}"}。', maxLength: 4e3 }, result_path: { type: "string", description: "#59 http-kb custom：响应 JSON 里结果列表的取值路径（如 data.records、items[0].hits；空字符串为响应本身就是列表），缺省 results。", maxLength: 200 }, title_field: { type: "string", description: "#59 http-kb custom：每条结果里标题的取值路径，缺省 title。", maxLength: 200 }, content_field: { type: "string", description: "#59 http-kb custom：每条结果里正文的取值路径（取不到的条目跳过），缺省 content。", maxLength: 200 }, score_field: { type: "string", description: "#59 http-kb custom：每条结果里分数的取值路径（用于多条排序），缺省 score。", maxLength: 200 } }, required: ["id", "type", "name", "enabled"], additionalProperties: false } }, problems: { type: "array", description: "登记里的问题（已按规则忽略或补齐）。", maxItems: 50, items: { type: "string", description: "一条。", maxLength: 500 } }, path: { type: "string", description: "sources.yaml 绝对路径（稿件仓库根）。", maxLength: 1e3 }, exists: { type: "boolean", description: "sources.yaml 是否已存在；不存在时按出厂登记读，第一次保存才写入。" }, data_dir: { type: "boolean", description: "插件私有数据目录是否可用（索引与令牌放在那里）。" }, commit: { type: "string", description: "source.save 的提交 SHA；未变化或 source.list 为空字符串。", maxLength: 64 } }, required: ["sources", "problems", "path", "exists", "data_dir", "commit"], additionalProperties: false },
    sourceRef: { type: "object", description: "#24 指定一个数据源。", properties: { id: { type: "string", description: "数据源 ID。", minLength: 1, maxLength: 40 } }, required: ["id"], additionalProperties: false },
    sourceTestInput: { type: "object", description: "#24 「测试」一个数据源。", properties: { id: { type: "string", description: "数据源 ID。", minLength: 1, maxLength: 40 }, q: { type: "string", description: "测试检索词；省略为「工作」。", maxLength: 200 } }, required: ["id"], additionalProperties: false },
    sourceTestOutput: { type: "object", description: "#24 测试结果：本地库真查一次，MCP 知识库真调 list_knowledge_bases + search_knowledge。失败 ok=false 并写中文原因（不报绿）。", properties: { ok: { type: "boolean", description: "是否成功。" }, ms: { type: "integer", description: "用时（毫秒）；MCP 知识库为 list_knowledge_bases 一次往返。", minimum: 0 }, message: { type: "string", description: "给人看的结果或失败原因（不含令牌）。", maxLength: 500 }, mode: { type: "string", description: "实际检索方式。", maxLength: 40 }, kbs: { type: "array", description: "MCP 知识库：可见的知识库。", maxItems: 50, items: { type: "object", description: "一个知识库。", properties: { id: { type: "string", description: "知识库 ID。", maxLength: 100 }, name: { type: "string", description: "名称。", maxLength: 200 } }, required: ["id", "name"], additionalProperties: false } }, hits: { type: "array", description: "命中样例（最多 5 条）。", maxItems: 5, items: { type: "object", description: "#24 资料块里的一条命中（每条都带来源类型与出处）。", properties: { type: { type: "string", description: "来源类型：doc 本稿资料、local 本地文件库、zzk MCP 知识库（含 wiki 与 #59 通用 MCP；键名沿用历史的 zzk）、http HTTP 知识库（#59）。", enum: ["doc", "local", "zzk", "http", "sample", "web"] }, title: { type: "string", description: "标题：MCP / HTTP 知识库为文档标题或 wiki 页面名；本地与本稿资料省略。", maxLength: 300 }, path: { type: "string", description: "路径：本地文件库为文件路径（家目录写作 ~）；本稿资料为相对稿件目录的 origin/… 或 assets/…；MCP 知识库省略。", maxLength: 1e3 }, locator: { type: "string", description: "定位：本地与本稿资料「第 n 行（第 k 段）」；MCP 知识库「第 n 块」；wiki「wiki:<slug>」。", maxLength: 200 }, quote: { type: "string", description: "命中处节选（最多 300 字）。", maxLength: 300 }, mode: { type: "string", description: "检索方式：fts（FTS5 trigram）、like（两字词）、fts+like、grep（本稿逐行）、hybrid/semantic/keyword（MCP 知识库）、wiki、mcp（#59 通用 MCP 工具）、dify/ragflow/fastgpt/custom（#59 HTTP 知识库）。", maxLength: 40 }, heading: { type: "string", description: "本地文件里命中段所在的最近一级标题；没有省略。", maxLength: 120 }, source_id: { type: "string", description: "来自哪个数据源（sources.yaml 的 id）。", maxLength: 40 } }, required: ["type", "locator", "quote", "mode"], additionalProperties: false } } }, required: ["ok", "ms", "message", "hits"], additionalProperties: false },
    reindexResult: { type: "object", description: "#24 重建本地索引的结果。", properties: { source_id: { type: "string", description: "数据源 ID。", maxLength: 40 }, total: { type: "integer", description: "这次遍历到的文件数。", minimum: 0 }, indexed: { type: "integer", description: "新建或更新的文件数。", minimum: 0 }, skipped: { type: "integer", description: "修改时间与大小未变而跳过的文件数。", minimum: 0 }, removed: { type: "integer", description: "库里有、这次没遍历到而删掉的文件数。", minimum: 0 }, too_large: { type: "integer", description: "超过大小上限未建索引的文件数（.md 为 4MB，#59 起办公文档原件为 20MB）。", minimum: 0 }, failed: { type: "integer", description: "读不出或抽取失败而跳过的文件数（#59：损坏、加密、缺 PDF/DOC 工具等，不中断整次重建）。", minimum: 0 }, missing: { type: "array", description: "不存在的根目录（中文原因）。", maxItems: 10, items: { type: "string", description: "一条。", maxLength: 600 } }, files: { type: "integer", description: "建完后库里的文件数。", minimum: 0 }, segs: { type: "integer", description: "建完后库里的段数。", minimum: 0 }, built_at: { type: "string", description: "完成时间（ISO 8601）。", maxLength: 40 }, ms: { type: "integer", description: "用时（毫秒）。", minimum: 0 }, failures: { type: "array", description: "#59 失败明细（最多 20 条）：「相对路径：中文原因」。", maxItems: 20, items: { type: "string", description: "一条。", maxLength: 600 } } }, required: ["source_id", "total", "indexed", "skipped", "removed", "too_large", "failed", "missing", "files", "segs", "built_at", "ms"], additionalProperties: false },
    sourceMcpDiscoverInput: { type: "object", description: "#59 探测一个 MCP 端点的工具（只发 initialize + tools/list，不调任何工具）。给 id 用已保存的端点与令牌（url / token 给了就覆盖）；不给 id 时必须给 url。", properties: { id: { type: "string", description: "已登记的 MCP 数据源 ID；省略为探测临时地址。", minLength: 1, maxLength: 40 }, url: { type: "string", description: "端点地址（http/https，允许内网）；给了 id 时可省（用已保存的）。", maxLength: 500 }, token: { type: "string", description: "令牌原文（只放进这次请求头，不写盘、不回传）；省略时用已保存的令牌（给了 id）或不带令牌。", maxLength: 2e3 } }, required: [], additionalProperties: false },
    sourceMcpDiscoverOutput: { type: "object", description: "#59 探测结果。失败 ok=false 并写中文原因（tools 为空）。", properties: { ok: { type: "boolean", description: "是否连通并拿到工具清单。" }, ms: { type: "integer", description: "用时（毫秒）。", minimum: 0 }, message: { type: "string", description: "给人看的结果或失败原因（不含令牌）。", maxLength: 500 }, tools: { type: "array", description: "端点声明的工具（最多 100 个），每个带只读判定与参数摘要。", maxItems: 100, items: { type: "object", description: "#59 端点声明的一个工具及只读判定。", properties: { name: { type: "string", description: "工具名。", maxLength: 128 }, description: { type: "string", description: "工具说明（最多 300 字）。", maxLength: 300 }, readonly: { type: "boolean", description: "能否作只读检索绑定：名称不含写入 / 删除 / 执行 / 问答类词，端点没有标注 destructiveHint 或 readOnlyHint:false，且名称含 search / query / retrieve / list / read 等或端点标注 readOnlyHint:true。" }, reason: { type: "string", description: "不能绑定时的中文原因；能绑定时省略。", maxLength: 300 }, params: { type: "array", description: "参数摘要（最多 30 个）。", maxItems: 30, items: { type: "object", description: "工具的一个参数（inputSchema.properties 摘要）。", properties: { name: { type: "string", description: "参数名。", maxLength: 64 }, type: { type: "string", description: "类型（string / integer / number / boolean / array / object / any，多种用 | 连接）。", maxLength: 40 }, required: { type: "boolean", description: "是否必填。" }, description: { type: "string", description: "参数说明（最多 200 字）。", maxLength: 200 } }, required: ["name", "type", "required", "description"], additionalProperties: false } }, query_param: { type: "string", description: "猜出的检索词参数名；猜不出省略。", maxLength: 64 }, limit_param: { type: "string", description: "猜出的条数参数名；猜不出省略。", maxLength: 64 } }, required: ["name", "description", "readonly", "params"], additionalProperties: false } }, suggested: { type: "object", description: "建议绑定的只读检索工具与参数名；没有可绑定的工具时省略。", properties: { tool_name: { type: "string", description: "工具名。", maxLength: 128 }, query_param: { type: "string", description: "检索词参数名。", maxLength: 64 }, limit_param: { type: "string", description: "条数参数名；没有为空字符串。", maxLength: 64 } }, required: ["tool_name", "query_param", "limit_param"], additionalProperties: false }, preset_hint: { type: "string", description: "端点同时提供 search_knowledge 与 list_knowledge_bases 时为 weknora（可直接用 weknora 接法），否则 generic。", enum: ["weknora", "generic"] } }, required: ["ok", "ms", "message", "tools"], additionalProperties: false },
    docArchiveInput: { type: "object", description: "#26 归档一篇已定稿的稿。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, project: { type: "string", description: "可选：顺手填「所属项目」（只改 meta.yaml，正文不动）；省略保留原值。", maxLength: 200 } }, required: ["id"], additionalProperties: false },
    docSearchInput: { type: "object", description: "#26 在稿件仓库全部稿（含冻结与归档）的正文里检索。", properties: { q: { type: "string", description: "检索词，按空白分成多个词，一段里每个词都出现才算命中；两字词走 LIKE。", maxLength: 100, minLength: 1 }, limit: { type: "integer", description: "最多返回条数，默认 20，上限 50。", minimum: 1, maximum: 50 }, stages: { type: "array", description: "只要这些阶段的稿；省略为全部阶段。", maxItems: 6, items: { type: "string", description: "阶段。", enum: ["new", "draft", "verify", "polish", "frozen", "archived"] } } }, required: ["q"], additionalProperties: false },
    docSearchOutput: { type: "object", description: "#26 稿库检索结果；无命中时 hits 为空数组（不报错）。", properties: { mode: { type: "string", description: "实际检索方式：fts（FTS5 trigram）/ like（全是两字词）/ fts+like / none（没有检索词）。", enum: ["fts", "like", "fts+like", "none"] }, terms: { type: "array", description: "切出的检索词。", maxItems: 8, items: { type: "string", description: "一个词。", maxLength: 100 } }, hits: { type: "array", description: "命中的段落。", maxItems: 50, items: { type: "object", description: "#26 稿库检索的一条命中（段落级）。", properties: { doc_id: { type: "string", description: "稿件 ID。", maxLength: 120 }, title: { type: "string", description: "稿件标题。", maxLength: 200 }, stage: { type: "string", description: "稿件阶段。", maxLength: 20 }, preset: { type: "string", description: "文体预设 ID。", maxLength: 60 }, project: { type: "string", description: "所属项目；未填为空字符串。", maxLength: 200 }, para: { type: "integer", description: "段号（[n]，与写作台同一口径，不含标题行）；标题行为 0。", minimum: 0 }, heading: { type: "string", description: "所在的最近一级标题；没有为空字符串。", maxLength: 120 }, snippet: { type: "string", description: "命中处节选（最多 160 字）。", maxLength: 400 } }, required: ["doc_id", "title", "stage", "preset", "project", "para", "heading", "snippet"], additionalProperties: false } }, docs: { type: "integer", description: "命中的稿数。", minimum: 0 }, indexed: { type: "object", description: "检索前的增量同步。", properties: { docs: { type: "integer", description: "库里的稿数。", minimum: 0 }, updated: { type: "integer", description: "这次重新入库的稿数。", minimum: 0 }, removed: { type: "integer", description: "这次从库里删掉的稿数。", minimum: 0 } }, required: ["docs", "updated", "removed"], additionalProperties: false } }, required: ["mode", "terms", "hits", "docs", "indexed"], additionalProperties: false },
    docReindexOutput: { type: "object", description: "#26 重建稿库索引的结果（清库后全量入库）。", properties: { total: { type: "integer", description: "遍历到的稿数。", minimum: 0 }, indexed: { type: "integer", description: "入库的稿数。", minimum: 0 }, skipped: { type: "integer", description: "签名未变跳过的稿数（重建时为 0）。", minimum: 0 }, removed: { type: "integer", description: "从库里删掉的稿数。", minimum: 0 }, failed: { type: "integer", description: "读不出的稿数。", minimum: 0 }, docs: { type: "integer", description: "库里的稿数。", minimum: 0 }, segs: { type: "integer", description: "库里的段数。", minimum: 0 }, ms: { type: "integer", description: "用时（毫秒）。", minimum: 0 }, root: { type: "string", description: "稿件仓库根目录。", maxLength: 1e3 } }, required: ["total", "indexed", "skipped", "removed", "failed", "docs", "segs", "ms", "root"], additionalProperties: false },
    sampleFromDocInput: { type: "object", description: "#26 把一篇定稿（冻结或归档）设为某文体的范文。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, preset: { type: "string", description: "目标文体预设 ID。", maxLength: 40, minLength: 1 } }, required: ["id", "preset"], additionalProperties: false },
    sampleFromDocOutput: { type: "object", description: "#26 设为范文的结果：入库则 added 有一条并已重算统计；内容逐字相同的已在范文里则 added 为空、already 给出那份范文。", properties: { preset_id: { type: "string", description: "文体预设 ID。", maxLength: 40 }, preset_name: { type: "string", description: "文体名称。", maxLength: 60 }, commit: { type: "string", description: "提交 SHA；没有入库为空字符串。", maxLength: 64 }, added: { type: "array", description: "入库的范文。", maxItems: 1, items: { type: "object", description: "一篇。", properties: { path: { type: "string", description: "Markdown 路径（相对预设目录），形如 samples/<稿名>.md。", maxLength: 200 }, chars: { type: "integer", description: "正文可见字符数。", minimum: 0 } }, required: ["path", "chars"], additionalProperties: false } }, already: { type: "array", description: "内容相同、已在范文里的那份（相对预设目录）。", maxItems: 1, items: { type: "string", description: "路径。", maxLength: 200 } }, message: { type: "string", description: "给人看的结果。", maxLength: 300 } }, required: ["preset_id", "preset_name", "commit", "added", "already", "message"], additionalProperties: false },
    pptPrepareOutput: { type: "object", description: "#26 派生 PPT 第一步：分好块的提示词（页面逐块调模型）与 outline 角色。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120 }, title: { type: "string", description: "稿件标题。", maxLength: 200 }, body_hash: { type: "string", description: "定稿正文 SHA-256；ppt.save 原样带回。", maxLength: 64 }, role: { type: "object", description: "outline（PPT 逐页稿）角色的生效值（全局 → 文体 → 本稿三层覆盖）。", properties: { role: { type: "string", description: "角色 ID。", maxLength: 20, enum: ["draft", "verify", "polish", "convert", "extract", "outline", "utility"] }, label: { type: "string", description: "角色中文名。", maxLength: 40 }, agent: { type: "string", description: "执行 Agent。", maxLength: 20, enum: ["ekko", "hermes", "dsh"] }, model: { type: "object", description: "角色的主模型。provider 与 model 同时为空表示「跟随对话栏所选模型」。", properties: { provider: { type: "string", description: "模型提供商（宿主模型目录的 provider）。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 }, reasoning_effort: { type: "string", description: "思考强度；空字符串为默认（不发 reasoning_effort）。", maxLength: 20, enum: ["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"] } }, required: ["provider", "model", "reasoning_effort"], additionalProperties: false }, channel: { type: "string", description: "通道。", maxLength: 20, enum: ["session", "oneshot"] }, permission: { type: "string", description: "权限。", maxLength: 20, enum: ["read", "propose", "none"] }, fallback: { type: "object", description: "备用模型（同一 Agent）：主模型报错或空回复时改用它重试一次。两项都为空表示不回退。", properties: { provider: { type: "string", description: "备用模型提供商。", maxLength: 200 }, model: { type: "string", description: "备用模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false }, instructions: { type: "string", description: "角色说明文件路径。", maxLength: 200 }, source: { type: "string", description: "覆盖层：builtin 内置默认 | global 全局 roles.yaml | preset 文体预设 | doc 本稿 meta.yaml overrides.roles | oneshot 仅本次。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, sources: { type: "object", description: "逐字段的来源层。", properties: { agent: { type: "string", description: "agent 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, model: { type: "string", description: "model 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, effort: { type: "string", description: "effort 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, channel: { type: "string", description: "channel 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, permission: { type: "string", description: "permission 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, fallback: { type: "string", description: "fallback 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] }, instructions: { type: "string", description: "instructions 来自哪一层。", maxLength: 20, enum: ["builtin", "global", "preset", "doc", "oneshot"] } }, required: ["agent", "model", "effort", "channel", "permission", "fallback", "instructions"], additionalProperties: false }, problems: { type: "array", description: "配置里被忽略的不合法项（中文说明）；没有为空数组。", maxItems: 50, items: { type: "string", description: "一条问题。", maxLength: 500 } } }, required: ["role", "label", "agent", "model", "channel", "permission", "fallback", "instructions", "source", "sources", "problems"], additionalProperties: false }, rules: { type: "array", description: "文体 PPT 规则文字（preset.yaml ppt_rules）。", maxItems: 40, items: { type: "string", description: "一条。", maxLength: 200 } }, rules_from: { type: "string", description: "PPT 规则出自哪个预设（沿继承链第一层非空的）；都没写为空字符串。", maxLength: 40 }, chunks: { type: "array", description: "提示词分块（每块不超过 10000 字正文）。", maxItems: 20, items: { type: "object", description: "一块。", properties: { part: { type: "integer", description: "第几块（1 起）。", minimum: 0 }, sections: { type: "array", description: "这块包含的节标题。", maxItems: 200, items: { type: "string", description: "节标题。", maxLength: 100 } }, prompt: { type: "string", description: "完整提示词。", maxLength: 4e4 } }, required: ["part", "sections", "prompt"], additionalProperties: false } } }, required: ["id", "title", "body_hash", "role", "rules", "rules_from", "chunks"], additionalProperties: false },
    pptSaveInput: { type: "object", description: "#26 派生 PPT 第二步：交回各块模型原文，服务端解析、核事实、跑规则、写 out/。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, body_hash: { type: "string", description: "ppt.prepare 给的正文哈希。", maxLength: 64, minLength: 1 }, outputs: { type: "array", description: "各块模型输出的原文（顺序同 chunks）。", maxItems: 20, items: { type: "string", description: "一块的原文。", maxLength: 6e4 } }, model: { type: "object", description: "实际使用的模型。", properties: { provider: { type: "string", description: "提供商。", maxLength: 200 }, model: { type: "string", description: "模型名。", maxLength: 200 } }, required: ["provider", "model"], additionalProperties: false } }, required: ["id", "body_hash", "outputs"], additionalProperties: false },
    pptSaveOutput: { type: "object", description: "#26 逐页稿已写入 out/pages.yaml 与 out/逐页稿.md，并做了只含 out/ 的提交。", properties: { pages: { type: "array", description: "留下的页。", maxItems: 40, items: { type: "object", description: "逐页稿的一页（只含冻结稿里的事实）。", properties: { no: { type: "integer", description: "页号（1 起）。", minimum: 0 }, title: { type: "string", description: "页标题。", maxLength: 60 }, bullets: { type: "array", description: "要点。", maxItems: 8, items: { type: "string", description: "一条。", maxLength: 160 } }, notes: { type: "string", description: "讲稿备注。", maxLength: 800 }, paras: { type: "array", description: "出自正文哪几段（[n]）。", maxItems: 30, items: { type: "integer", description: "段号。", minimum: 1 } }, facts: { type: "array", description: "这页用到的数字与专名及其在正文里的段号。", maxItems: 40, items: { type: "object", description: "一处。", properties: { kind: { type: "string", description: "number 数字 / name 专名。", enum: ["number", "name"] }, text: { type: "string", description: "原文写法。", maxLength: 200 }, para: { type: "integer", description: "首次出现在正文第几段（标题为 0）。", minimum: 0 } }, required: ["kind", "text", "para"], additionalProperties: false } } }, required: ["no", "title", "bullets", "notes", "paras", "facts"], additionalProperties: false } }, removed: { type: "array", description: "因含正文里没有的数字或专名而删去的内容；超出页数上限未生成的页另记一条 overflow。", maxItems: 100, items: { type: "object", description: "一处。", properties: { page: { type: "integer", description: "模型给的第几页。", minimum: 0 }, field: { type: "string", description: "title 标题（整页删）/ bullet 要点 / notes 讲稿一句 / overflow 超出 40 页上限未生成的页（page 为 41，text 列出页号范围与标题，排在最前）。", enum: ["title", "bullet", "notes", "overflow"] }, text: { type: "string", description: "删去的文字。", maxLength: 800 }, reason: { type: "string", description: "原因。", maxLength: 400 } }, required: ["page", "field", "text", "reason"], additionalProperties: false } }, checks: { type: "array", description: "PPT 规则检查。", maxItems: 42, items: { type: "object", description: "一条。", properties: { rule: { type: "string", description: "规则文字。", maxLength: 200 }, source: { type: "string", description: "preset 文体规则 / builtin 内置。", enum: ["preset", "builtin"] }, status: { type: "string", description: "pass 符合 / fail 不符合 / manual 程序认不出、需人工对照。", enum: ["pass", "fail", "manual"] }, detail: { type: "string", description: "明细。", maxLength: 800 } }, required: ["rule", "source", "status", "detail"], additionalProperties: false } }, rules_from: { type: "string", description: "PPT 规则出自哪个预设；没写为空字符串。", maxLength: 40 }, commit: { type: "string", description: "提交 SHA；内容与上次相同为空字符串。", maxLength: 64 }, generated_at: { type: "string", description: "生成时间。", maxLength: 40 }, files: { type: "object", description: "相对稿件目录的文件。", properties: { yaml: { type: "string", description: "out/pages.yaml。", maxLength: 100 }, md: { type: "string", description: "out/逐页稿.md。", maxLength: 100 } }, required: ["yaml", "md"], additionalProperties: false }, paths: { type: "object", description: "绝对路径（交给 PPT Master）。", properties: { yaml: { type: "string", description: "pages.yaml。", maxLength: 1e3 }, md: { type: "string", description: "逐页稿.md。", maxLength: 1e3 }, dir: { type: "string", description: "out/ 目录。", maxLength: 1e3 } }, required: ["yaml", "md", "dir"], additionalProperties: false } }, required: ["pages", "removed", "checks", "rules_from", "commit", "generated_at", "files", "paths"], additionalProperties: false },
    pptDownloadInput: { type: "object", description: "#26 取回逐页稿文件供浏览器下载。", properties: { id: { type: "string", description: "稿件 ID。", maxLength: 120, minLength: 1 }, which: { type: "string", description: "md 逐页稿.md（默认）/ yaml pages.yaml。", enum: ["md", "yaml"] } }, required: ["id"], additionalProperties: false },
    pptDownloadOutput: { type: "object", description: "#26 逐页稿文件内容。", properties: { name: { type: "string", description: "文件名。", maxLength: 80 }, bytes: { type: "integer", description: "字节数。", minimum: 0 }, data_base64: { type: "string", description: "文件内容 base64。", maxLength: 18e5 }, path: { type: "string", description: "绝对路径。", maxLength: 1e3 } }, required: ["name", "bytes", "data_base64", "path"], additionalProperties: false },
    sourceExcludeInput: { type: "object", description: "#26 「不再从这个文件取」：给数据源加一条排除规则。", properties: { id: { type: "string", description: "数据源 ID。", maxLength: 40, minLength: 1 }, path: { type: "string", description: "命中的路径：本地文件库为文件路径（可带 ~），MCP 知识库为命中标题；服务端换成相对根目录的路径作规则。", maxLength: 1e3 }, pattern: { type: "string", description: "直接给通配规则（优先于 path）。", maxLength: 200 } }, required: ["id"], additionalProperties: false },
    sourceExcludeOutput: { type: "object", description: "#26 加排除规则后的数据源列表；rule 是加上（或早已命中）的那条，added=false 表示已被现有规则排除、没有改文件。", properties: { sources: { type: "array", description: "按优先级排列的数据源。", maxItems: 20, items: { type: "object", description: "#24 设置页里的一个数据源（登记 + 现状）。", properties: { id: { type: "string", description: "数据源 ID：小写字母、数字、连字符，1–40 位。", minLength: 1, maxLength: 40 }, type: { type: "string", description: "类型：folder-of-doc 本稿资料、fts 本地文件库、mcp MCP 知识库、http-kb HTTP 知识库（#59：Dify / RAGFlow / FastGPT / 通用 REST）、preset-samples 范文、host-tool 联网（本期只登记）。", enum: ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"] }, name: { type: "string", description: "显示名称。", minLength: 1, maxLength: 40 }, enabled: { type: "boolean", description: "是否参与检索；本稿资料总是启用。" }, roots: { type: "array", description: "fts：根目录（可写 ~/…）。", maxItems: 10, items: { type: "string", description: "一个根目录。", maxLength: 500 } }, include: { type: "array", description: "fts：包含的文件通配（只认 ** / * / ?），省略为 **/*.md。#59 起可含 .docx .xlsx .pptx .odt .rtf .txt .csv（内置抽取）及 .pdf .doc（本机有工具时）。", maxItems: 12, items: { type: "string", description: "一条通配。", maxLength: 200 } }, url: { type: "string", description: "mcp：端点地址；http-kb：服务地址（三家模板填服务根地址，custom 填完整检索接口地址，可含 {{query}} 占位）。都只认 http/https，允许内网自部署；空字符串为未配置。令牌 / API Key 不在这里。", maxLength: 500 }, mode: { type: "string", description: "mcp：search_knowledge 的检索模式。", enum: ["hybrid", "semantic", "keyword"] }, wiki: { type: "boolean", description: "mcp：起草前是否同时查 wiki（wiki_search）。" }, roots_status: { type: "array", description: "fts：每个根目录是否存在、能索引到多少个文件。", maxItems: 10, items: { type: "object", description: "一个根目录的状态。", properties: { root: { type: "string", description: "根目录（原样）。", maxLength: 500 }, exists: { type: "boolean", description: "文件夹是否存在。" }, count: { type: "integer", description: "include 命中的文件数。", minimum: 0 }, reason: { type: "string", description: "不存在时的中文原因。", maxLength: 600 } }, required: ["root", "exists", "count"], additionalProperties: false } }, index: { type: "object", description: "fts：本地索引现状。", properties: { files: { type: "integer", description: "已索引文件数。", minimum: 0 }, segs: { type: "integer", description: "已索引段数。", minimum: 0 }, built_at: { type: "string", description: "上次建索引时间（ISO 8601）；从未建为空字符串。", maxLength: 40 }, running: { type: "boolean", description: "正在重建。" }, error: { type: "string", description: "索引库读不出时的中文原因（原文只进插件日志）；正常时省略。", maxLength: 300 } }, required: ["files", "segs", "built_at", "running"], additionalProperties: false }, token_set: { type: "boolean", description: "mcp / http-kb：令牌或 API Key 是否已配置（只给这个布尔，不回传原文）。" }, exclude: { type: "array", description: "#26 排除规则（通配 ** / * / ?）：本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配，命中任一条即不取。sources.yaml 没写这个键时为建议值；写成空列表＝不排除。", maxItems: 30, items: { type: "string", description: "一条通配。", maxLength: 200 } }, mcp_preset: { type: "string", description: "#59 mcp：接法。weknora（缺省，8 个只读工具白名单；老登记没有这个键都读作它）| generic（任意 MCP 端点，只调绑定的一个只读检索工具）。", enum: ["weknora", "generic"] }, tool_name: { type: "string", description: "#59 mcp generic：绑定的只读检索工具名（source.mcp_discover 探测后选定；未绑定为空字符串，检索时跳过）。", maxLength: 128 }, query_param: { type: "string", description: "#59 mcp generic：检索词放进工具参数的哪个键，缺省 query。", maxLength: 64 }, limit_param: { type: "string", description: "#59 mcp generic：条数放进哪个键；空字符串为不传条数。", maxLength: 64 }, extra_args: { type: "object", description: '#59 mcp generic：每次调用都带上的固定参数（键值表，JSON 不超过 2000 字；如 {"knowledge_base_id": "kb1"}）。', properties: {}, required: [], additionalProperties: true }, provider: { type: "string", description: "#59 http-kb：服务类型。dify | ragflow | fastgpt（三家开箱模板）| custom（通用 REST：自定义地址 / 请求头 / Body 模板与结果路径）。", enum: ["dify", "ragflow", "fastgpt", "custom"] }, dataset_ids: { type: "array", description: "#59 http-kb：知识库 ID（Dify 数据集 ID、RAGFlow dataset_ids、FastGPT datasetId）；三家模板启用前至少一个；custom 里可用 {{dataset_id}} / {{dataset_ids}} 占位。", maxItems: 10, items: { type: "string", description: "一个知识库 ID。", maxLength: 200 } }, top_k: { type: "integer", description: "#59 http-kb：每次最多取几条（1–20，缺省 6；起草资料块最多带 6 条）。", minimum: 1, maximum: 20 }, method: { type: "string", description: "#59 http-kb custom：请求方法，缺省 POST。", enum: ["GET", "POST"] }, headers: { type: "object", description: "#59 http-kb custom：额外请求头（键值表，最多 10 个）。Authorization / Cookie / X-API-Key 等敏感头只能写 {{api_key}} 占位，写明文即判为问题并丢弃；没有头引用 {{api_key}} 时默认带 Authorization: Bearer <API Key>。", properties: {}, required: [], additionalProperties: true }, body_template: { type: "string", description: '#59 http-kb custom：POST 的 JSON Body 模板；字符串值里的 {{query}} {{top_k}} {{dataset_id}} {{dataset_ids}} 按本次检索替换（整串恰为 "{{top_k}}" / "{{dataset_ids}}" 时换成数字 / 列表）。缺省 {"query": "{{query}}", "top_k": "{{top_k}}"}。', maxLength: 4e3 }, result_path: { type: "string", description: "#59 http-kb custom：响应 JSON 里结果列表的取值路径（如 data.records、items[0].hits；空字符串为响应本身就是列表），缺省 results。", maxLength: 200 }, title_field: { type: "string", description: "#59 http-kb custom：每条结果里标题的取值路径，缺省 title。", maxLength: 200 }, content_field: { type: "string", description: "#59 http-kb custom：每条结果里正文的取值路径（取不到的条目跳过），缺省 content。", maxLength: 200 }, score_field: { type: "string", description: "#59 http-kb custom：每条结果里分数的取值路径（用于多条排序），缺省 score。", maxLength: 200 } }, required: ["id", "type", "name", "enabled"], additionalProperties: false } }, problems: { type: "array", description: "登记里的问题（已按规则忽略或补齐）。", maxItems: 50, items: { type: "string", description: "一条。", maxLength: 500 } }, path: { type: "string", description: "sources.yaml 绝对路径（稿件仓库根）。", maxLength: 1e3 }, exists: { type: "boolean", description: "sources.yaml 是否已存在；不存在时按出厂登记读，第一次保存才写入。" }, data_dir: { type: "boolean", description: "插件私有数据目录是否可用（索引与令牌放在那里）。" }, commit: { type: "string", description: "source.save 的提交 SHA；未变化或 source.list 为空字符串。", maxLength: 64 }, rule: { type: "string", description: "那条规则。", maxLength: 200 }, added: { type: "boolean", description: "这次是否新加了规则（写了 sources.yaml 并提交）。" } }, required: ["sources", "problems", "path", "exists", "data_dir", "commit", "rule", "added"], additionalProperties: false }
  },
  rpc: {
    "doc.list": { description: "列出文稿，按最近修改倒序，支持阶段过滤与游标分页。", input: "docListInput", output: "docListOutput" },
    "doc.create": { description: "新建一篇稿：建目录、写 draft.md/meta.yaml/sources.yaml，并做一次 Git 提交。", input: "docCreateInput", output: "docCreateOutput" },
    "doc.get": { description: "读取单篇稿的 meta、正文、哈希与待处理修改。绑定的宿主会话已被删除（sessions.get 返回 404）时先解绑（meta.session_id 置空并提交「解绑失效会话」），返回空 session_id；其他探测失败不改绑定。", input: "docId", output: "docGetOutput" },
    "doc.save": { description: "保存人的直接编辑；base_hash 不符返回 conflict；冻结稿拒绝；保存即提交。", input: "docSaveInput", output: "docSaveOutput" },
    "doc.history": { description: "稿件目录的 Git 提交历史。", input: "docId", output: "docHistoryOutput" },
    "doc.set_stage": { description: "切换 draft/verify/polish 阶段；冻结稿拒绝。", input: "docSetStageInput", output: "docMetaOutput" },
    "doc.freeze": { description: "定稿冻结：阶段置 frozen 并提交，之后正文与修改一律拒绝，没有解冻；再改用 doc.fork 另起新稿。", input: "docId", output: "docMetaOutput" },
    "doc.rename": { description: "#28 改标题：只改 meta.yaml 的 title 并提交「改标题：旧 → 新」，稿件 ID / 目录不变；导出 Word 文件名、归档页、检索结果随之显示新标题。空白标题 invalid_input；定稿 / 归档稿同样可改（只动 meta.yaml 的 title，正文、body_hash、闸门、阶段不变）；与原标题相同返回 unchanged、不提交。", input: "docRenameInput", output: "docRenameOutput" },
    "doc.delete": { description: "#54 删除稿件：任何阶段（未定稿 / 已定稿 / 已归档）都能删；只删该稿目录 docs/YYYY/MM/<id>/（正文、附件、修改轮次、核实清单、出件），目录外一个文件都不碰；在仓库写锁里一次提交「删除稿件：<标题>」。没有回收站、没有软删除，恢复靠 Git 历史。删前尽力归档本稿绑过的宿主会话（session_id、agent_sessions、verify_session_id），归档失败只记日志、不影响删除；删后从稿库索引移除并发 doc.updated（reason=delete）。稿不存在返回 not_found；Git 提交失败时目录原样恢复、HEAD 不变，返回 internal_error「删除稿件失败（出错原因已记入插件日志）」。", input: "docId", output: "docDeleteOutput" },
    "doc.fork": { description: "另起新稿（R5）：以已定稿的稿为底复制正文建一篇 draft 阶段的新稿并提交，底稿不动；未定稿返回 not_frozen，冻结正文与记录哈希不符返回 conflict。", input: "docForkInput", output: "docForkOutput" },
    "doc.attach": { description: "对话附件存档（#11）：宿主上传失败时的回退，以及办公文档（docx/doc/pdf/xlsx/pptx/rtf/odt）的固定通道：写入该稿 origin/，办公文档转出 <文件名>.md（#58 起内置转换优先，pdf/doc 用本机工具），原件与 .md 同一次提交，返回相对路径；不改正文。冻结稿返回 frozen，超限返回 too_large。", input: "docAttachInput", output: "docAttachOutput" },
    "doc.import_file": { description: "导入 Word/PDF 等原件，后台转换，立即返回任务号；完成后发 task.done。", input: "importFileInput", output: "taskRef" },
    "task.get": { description: "查询后台任务（导入、出件、范文入库、重建索引）状态；出件完成时带 export 结果，范文入库结束时带 samples 结果，重建索引带 progress 与 reindex 结果。", input: "taskRef", output: "taskState" },
    "export.docx": { description: "#20 出件（不经模型）：后台用自动探测到的 Python（#58：GONGWEN_PYTHON → 插件数据目录 venv → PATH → 常见安装位置，须 ≥3.9 且装有 python-docx 与 PyYAML；找不到时任务失败并给中文安装指引）跑 scripts/export 的 md2docx（--doc-dir 限制图片只能取稿件目录内）→ verify_docx XML 校验 → notes 写作说明，产物写入稿件 out/ 并做一次只含 out/ 的提交；立即返回任务号，完成后 task.get 的 export 字段给出结果并发 task.done（kind=export）。冻结稿照常允许，不改 draft.md 与阶段；未定稿也允许，结果标为过程稿。", input: "exportDocxInput", output: "exportStartOutput" },
    "export.notes": { description: "#20 只生成写作说明（来源清单 + 待核定事项）到 out/写作说明.md 并提交，返回全文；冻结稿照常允许。", input: "docId", output: "exportNotesOutput" },
    "asset.add": { description: "正文配图：把一张图片（PNG / JPG / GIF / BMP）存进该稿 assets/ 并提交，返回相对路径，正文里写 ![说明](assets/文件名) 即可引用；同名同内容复用。不改正文。冻结稿返回 frozen，超限 too_large，不是图片 invalid_input。", input: "assetAddInput", output: "assetAddOutput" },
    "asset.list": { description: "列出该稿 assets/ 下能进正文的图片（路径与字节数）。", input: "assetListInput", output: "assetListOutput" },
    "asset.get": { description: "读回该稿 assets/ 下一张图片（base64）供稿纸显示；路径只接受 assets/<文件名>。", input: "assetGetInput", output: "assetGetOutput" },
    "export.download": { description: "#20 读回 out/ 下的 .docx 供浏览器下载（base64）；文件名只接受 out/ 内的 .docx 名，超过 1,300,000 字节返回 too_large 并给出取件路径。", input: "exportDownloadInput", output: "exportDownloadOutput" },
    "change.list": { description: "列出稿件的修改轮次。", input: "changeListInput", output: "roundList" },
    "change.decide": { description: "逐条接受或拒绝修改；接受按原文片段定位写入，片段不存在标为 stale；处理后提交。", input: "changeDecideInput", output: "changeDecideOutput" },
    "chat.prepare": { description: "为本稿准备对话：按所选执行 Agent（#15；#55 起默认且唯一为 Hermes）取本稿该 Agent 的会话；没有、或该会话已在宿主被删除（#14，sessions.get 返回 404）时新建（hermes/dsh 按 agent 建会话），新建后立即在宿主归档（失败只记日志、archived=false，不阻断），已有会话未归档的补归档；该会话写入 meta.yaml 并设为当前绑定会话（session_id）；返回会话 ID 与本次运行指令；指令限定只用本插件三个工具、不调用宿主会话任务/任务计划工具，定稿稿写明出路是另起新稿。#21：返回本稿当前角色的生效值 role，指令里带角色说明；输入 by 记下本轮实际使用的模型，之后提出的修改按它记 by（主模型失败改用备用模型时页面以新的 by 再调一次）。 #24：起草、润色阶段运行前按数据源顺序检索（本稿资料 → 本地文件库 → MCP 知识库），命中拼进上下文包「资料」块，实际带入的条目去重追加进本稿 sources.yaml 并提交；MCP 知识库不通时资料块写明不可用。", input: "chatPrepareInput", output: "chatPrepareOutput" },
    "roles.get": { description: "#21 读稿件仓库根的 roles.yaml（不存在时按内置默认新建并提交「初始化角色配置」），返回七个角色的完整配置与配置问题。", input: "empty", output: "rolesOutput" },
    "roles.save": { description: "#21 设置页保存「模型分工」：整批校验（通道/权限组合、模型成对填写、备用模型不同于主模型等），通过后逐字段写回 roles.yaml（保留注释与其他键）并提交「更新角色配置」；有问题整批不写，返回 invalid_input 与中文说明。", input: "rolesSaveInput", output: "rolesOutput" },
    "role.resolve": { description: "#21 某篇稿某个角色的生效值：全局 roles.yaml → 文体预设（尚无，空）→ 本稿 overrides.roles → 仅本次，逐字段写明来源层。只读。", input: "roleResolveInput", output: "roleResolved" },
    "role.override": { description: "#21「本稿都用」：把角色的 Agent/模型/备用模型写进本稿 meta.yaml 的 overrides.roles 并提交；clear 清除。已定稿的稿返回 frozen。", input: "roleOverrideInput", output: "roleOverrideOutput" },
    "change.rewrite_with": { description: "#22 换模型重写：页面已用另一个模型（宿主 models.respond 一次性调用）把选中的一段重写好，这里按稿件阶段与当前角色权限把关后，把选中的新版落成一轮只有一条的 pending 修改（via=rewrite，by 记实际模型），不写正文；选段后正文改过、段号与原文都对不上时记为 stale。check=true 只做闸门与定位检查、不写文件。被拒时 status=refused，message 以 REFUSAL_MARK 开头。", input: "changeRewriteInput", output: "changeRewriteOutput" },
    "change.adopt": { description: "#45 无工具模式：执行 Agent 拿不到写作台工具时，页面从助手回复里抽出 gongwen-changes 代码块（JSON 数组，每项 {para, quote, after, reason}）交到这里，落成一轮 pending 修改（每条 via=no_tools，不写正文）。与 propose_changes 工具走同一段闸门与 repo.propose：定稿 / 归档 / 核实阶段 stage_forbidden、角色只读 role_forbidden、base_hash 不符 stale_base、原文找不到或不唯一 anchor_not_found / anchor_ambiguous、润色阶段数字专名有变记 blocked；被拒时 ok=false、什么都不写。成功后发 changes.added。", input: "changeAdoptInput", output: "changeAdoptOutput" },
    "usage.stats": { description: "#22 设置页「用量与采纳」：扫稿件仓库所有 changes/*.yaml，按模型 × 文体（meta.preset）统计修改条数、已接受、已拒绝、待处理、失效与采纳率。只读，不另存统计账；按稿件文件签名在内存缓存。", input: "empty", output: "usageStatsOutput" },
    "preset.list": { description: "#23 列出文体预设（presets/<id>/preset.yaml）；presets/ 不存在时先建出厂「空白」并提交「初始化文体预设」。", input: "empty", output: "presetListOutput" },
    "preset.get": { description: "#23 读一个文体预设：本身的值、extends 继承后的生效值（逐项 from）、范文与统计、上次提取结果、问题。", input: "presetIdInput", output: "presetGetOutput" },
    "preset.save": { description: "#23 新建 / 重命名 / 保存文体预设（骨架、规则、标题句式、继承、范文用法）；baseline 给出时同写 extracted.yaml。只改给出的键，其余原样；继承成环或不存在整批拒绝；一次提交。", input: "presetSaveInput", output: "presetSaveOutput" },
    "preset.remove": { description: "#23 删除文体预设目录并提交；出厂空白、被继承的拒绝。引用它的稿件按空白拼装并如实标注。", input: "presetIdInput", output: "presetRemoveOutput" },
    "preset.add_samples": { description: "#23 范文入库（后台任务，task.get 的 samples 字段给结果，完成发 task.done kind=samples）：文本类直接落 samples/<名>.md，办公文档转 Markdown（#58 起内置转换优先），原件与 .md 同一次提交；每篇写 <md>.stats.json（程序统计），并更新 preset.yaml 的 samples 与 style.measured。挂插件级中止信号。", input: "presetAddSamplesInput", output: "taskRef" },
    "preset.extract": { description: "#23 提取准备：返回按段编号、按一级标题分块的范文与 extract 角色生效值；模型调用在页面（models.respond），结果经人删改后用 preset.save 生效。", input: "presetIdInput", output: "presetExtractOutput" },
    "context.preview": { description: "#23 「引用内容」：本稿本次运行的上下文包（角色指令 → 骨架 → 硬规则 → 文风 → 范文节选 → 口径 → 资料目录 → 检索工具），off 为临时取消的块，只读不写文件。 #24：资料块与 chat.prepare 同一检索，但不写来源清单。", input: "contextPreviewInput", output: "contextPreviewOutput" },
    "verify.start": { description: "#25 开核实：另起一条独立核实会话（不与起草会话共用），写 meta.verify_session_id，阶段转核实；返回只含正文、来源清单、台账、文体硬规则的指令。冻结稿、空正文拒绝。", input: "verifyStartInput", output: "verifyStartOutput" },
    "verify.submit_text": { description: "#55 无工具核实交清单：核实会话拿不到写作台工具时，页面从回复里的 gongwen-review 代码块解析出清单交到这里；只调与 submit_review 工具同一个 submitReview（同一份闸门：已定稿 / 不在核实阶段 stage_forbidden、不是这次核实会话或令牌对不上 session_mismatch、正文改过 stale_base），每条记 via=no_tools。被拒时 ok=false、什么都不写。成功后发 review.updated。", input: "verifySubmitTextInput", output: "verifySubmitTextOutput" },
    "verify.get": { description: "#25 读核实清单、三道闸门状态（按当前正文哈希判定）、文体要求的必过闸与最近一次校验结果。", input: "docId", output: "verifyGetOutput" },
    "verify.ack": { description: "#25 把清单条目标为已知悉 / 已解决 / 重新打开（只改 review/NNN.yaml）。", input: "verifyAckInput", output: "verifyAckOutput" },
    "gate.pass": { description: "#25 人工过闸：核实通过（要有按当前正文的清单，且「严重」问题都已处理）、润色完成（润色阶段、无待处理修改、校验闸有效）。", input: "gatePassInput", output: "gatePassOutput" },
    "check.run": { description: "#25 自动校验（不经模型）：数字对台账与来源、专名口径、文体规则 check: program；后台任务（task.get，kind=check），结果写 review/check.yaml，没有错误即写校验闸。", input: "docId", output: "taskRef" },
    "doc.diff": { description: "#25 本轮修改对上一版：当前正文与某个旧版按段比较。", input: "docDiffInput", output: "docDiffOutput" },
    "verify.sources": { description: "#25 本稿对来源：正文段落与 sources.yaml 条目的对应（数字一致 / 冲突 / 原文重合）。", input: "docId", output: "sourcesMatchOutput" },
    "ledger.get": { description: "#25 读本稿用的数据台账（ledger/<项目>.yaml，项目为空用 common.yaml）。", input: "docId", output: "ledgerGetOutput" },
    "ledger.save": { description: "#25 保存数据台账；文件读不出时拒绝，不覆盖。", input: "ledgerSaveInput", output: "ledgerSaveOutput" },
    "opinion.list": { description: "#25 本稿的领导意见与规则候选。", input: "docId", output: "opinionListOutput" },
    "opinion.add": { description: "#25 记一条领导意见并生成规则候选与重复提示（只提案，不写 preset.yaml）。冻结稿也可记。", input: "opinionAddInput", output: "opinionOutput" },
    "opinion.adopt": { description: "#25 人确认后把候选加入本稿文体的 rules（追加，其余不动）。", input: "opinionAdoptInput", output: "opinionOutput" },
    "opinion.dismiss": { description: "#25 不采纳某条意见的规则候选。", input: "opinionIdInput", output: "opinionOutput" },
    "env.info": { description: "后端运行环境自检（只读）：Node、node:sqlite、导出用 Python（逐个候选的探测结论）、文档转换各格式走什么、本机公文字体、anydoc（可选）、git，以及缺什么时的中文安装指引。", input: "empty", output: "envInfo" },
    "source.list": { description: "#24 数据源登记（仓库根 sources.yaml，不存在按出厂登记）与现状：本地库各根目录能索引的文件数与索引现状、MCP 令牌是否已配置（不回传令牌）。只读。", input: "empty", output: "sourceListOutput" },
    "source.save": { description: "#24 保存数据源登记（整表、顺序即优先级）写入 sources.yaml 并提交「更新数据源配置」；同 ID 条目的其他键原样保留。令牌只写进插件私有目录（0600），不进稿件仓库、不回传。#59 令牌 / API Key 只接受 mcp 与 http-kb 数据源；mcp 行给了 mcp_preset 才改接法（不给保留文件原值），http-kb 行没给的字段保留文件原值。", input: "sourceSaveInput", output: "sourceListOutput" },
    "source.test": { description: "#24 测试一个已保存的数据源：本地库真查一次（两字词走 LIKE）；MCP 知识库真调 list_knowledge_bases 与 search_knowledge，返回库名、耗时与命中样例。#59 通用 MCP 先 tools/list 核对绑定的只读检索工具再用它真查一次；HTTP 知识库按服务类型真查一次。失败返回 ok=false 与中文原因。", input: "sourceTestInput", output: "sourceTestOutput" },
    "source.reindex": { description: "#24 重建一个本地文件库的 FTS5 索引（增量：修改时间与大小未变的跳过），后台任务，task.get 查进度与结果、task.done 通知；索引库在插件私有目录。", input: "sourceRef", output: "taskRef" },
    "source.mcp_discover": { description: "#59 探测一个 MCP 端点（通用 MCP 接法用）：只发 initialize + tools/list，不调任何工具；列出每个工具能否作只读检索绑定（写入 / 删除 / 执行 / 问答类一律拦截）与参数摘要，并给出建议绑定。不写任何文件；令牌只进这次请求头、不回传。失败返回 ok=false 与中文原因。", input: "sourceMcpDiscoverInput", output: "sourceMcpDiscoverOutput" },
    "doc.archive": { description: "#26 归档（frozen → archived）：只改 meta.yaml（可顺手填项目）并提交，正文与修改不动；未定稿 not_frozen，已归档 archived；没有解档，再改用 doc.fork。", input: "docArchiveInput", output: "docMetaOutput" },
    "doc.search": { description: "#26 稿库全文检索：先增量同步稿库索引（插件私有目录），再按段落检索全部稿（含冻结与归档），返回稿名、段号、片段；无命中返回空列表。", input: "docSearchInput", output: "docSearchOutput" },
    "doc.reindex": { description: "#26 清空并重建稿库索引。", input: "empty", output: "docReindexOutput" },
    "sample.from_doc": { description: "#26 设为范文：只读定稿正文，作为 samples/<稿名>.md 入库并重算统计、提交；内容相同已在范文里的不重复入库。", input: "sampleFromDocInput", output: "sampleFromDocOutput" },
    "ppt.prepare": { description: "#26 派生 PPT 第一步：从冻结稿切节分块拼 outline 提示词（模型调用在页面）。未定稿 not_frozen。", input: "docId", output: "pptPrepareOutput" },
    "ppt.save": { description: "#26 派生 PPT 第二步：解析模型输出、逐页对回冻结稿事实（删去正文外数字与专名）、跑文体 PPT 规则，写 out/pages.yaml 与 out/逐页稿.md，只提交 out/。", input: "pptSaveInput", output: "pptSaveOutput" },
    "ppt.download": { description: "#26 取回 out/逐页稿.md 或 out/pages.yaml（浏览器下载，交 PPT Master）。", input: "pptDownloadInput", output: "pptDownloadOutput" },
    "source.exclude": { description: "#26 「不再从这个文件取」：给本地文件库或 MCP 知识库加一条排除规则并提交 sources.yaml（写锁里重读再改；只改这一个数据源的 exclude 键，原来没写的先展开建议值；其他数据源不动）；已被现有规则排除的不改文件。", input: "sourceExcludeInput", output: "sourceExcludeOutput" }
  },
  tools: {
    submit_review: { description: "仅核实阶段、由本稿独立核实会话调用：写一份核实清单（review/NNN.yaml），不改稿；不在核实阶段、不是核实会话、base_hash 不符分别拒绝（content 以【…清单未提交】开头）。", input: "submitReviewInput", output: "toolResult" },
    get_document: { description: "只读：返回带段号的正文、阶段与 body_hash。", input: "getDocumentInput", output: "toolResult" },
    propose_changes: { description: "按阶段判权限后写入一轮修改（不改正文）：verify/frozen/archived 返回 stage_forbidden；当前角色权限不是 propose 时返回 role_forbidden（#21）；每条修改记 by（角色/Agent/模型）；base_hash 不符返回 stale_base；原文片段找不到返回 anchor_not_found。", input: "proposeChangesInput", output: "toolResult" },
    search_local: { description: "只读：在稿件仓库所有 draft.md 中查找词语，返回片段与稿件 ID。", input: "searchLocalInput", output: "toolResult" }
  },
  commands: {},
  actions: {},
  events: {
    "review.updated": { description: "#25 核实清单有新的一份，页面刷新核实台。", model: "reviewUpdatedEvent", audience: "plugin" },
    "changes.added": { description: "助手提交了一轮修改，页面刷新修改条。", model: "changesAddedEvent", audience: "plugin" },
    "doc.updated": { description: "正文或阶段变化，页面重新读取。", model: "docUpdatedEvent", audience: "plugin" },
    "task.done": { description: "后台导入、出件、范文入库或重建索引任务结束。", model: "taskDoneEvent", audience: "plugin" }
  },
  storage: {},
  checkpoints: {}
};

// sdk/harness/contracts.mjs
var types = /* @__PURE__ */ new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);
var keywords = /* @__PURE__ */ new Set(["type", "description", "properties", "required", "additionalProperties", "items", "enum", "minimum", "maximum", "minLength", "maxLength", "maxItems"]);
var reserved = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
function assertSchema(schema, path = "schema", depth = 0) {
  if (depth > 32 || !schema || typeof schema !== "object" || Array.isArray(schema) || !types.has(schema.type)) throw new Error(`${path}: invalid schema`);
  if (typeof schema.description !== "string" || !schema.description.trim()) throw new Error(`${path}: every structure and field needs a description`);
  for (const key of Object.keys(schema)) if (!keywords.has(key)) throw new Error(`${path}: unsupported keyword ${key}`);
  if (schema.type === "object") {
    if (!schema.properties || typeof schema.properties !== "object" || Array.isArray(schema.properties) || typeof schema.additionalProperties !== "boolean" || !Array.isArray(schema.required)) throw new Error(`${path}: declare properties, required and additionalProperties explicitly`);
    for (const [key, value] of Object.entries(schema.properties)) {
      if (reserved.has(key)) throw new Error(`${path}: reserved field ${key}`);
      assertSchema(value, `${path}.${key}`, depth + 1);
    }
    if (schema.required.some((key) => !Object.hasOwn(schema.properties, key))) throw new Error(`${path}: required field has no definition`);
  } else if (schema.properties || schema.required || schema.additionalProperties !== void 0) throw new Error(`${path}: object keywords require object type`);
  if (schema.type === "array") assertSchema(schema.items, `${path}[]`, depth + 1);
  else if (schema.items) throw new Error(`${path}: items requires array type`);
  for (const key of ["minimum", "maximum", "minLength", "maxLength", "maxItems"]) {
    if (schema[key] === void 0) continue;
    const numeric = ["minimum", "maximum"].includes(key);
    if (!Number.isFinite(schema[key]) || !numeric && (!Number.isInteger(schema[key]) || schema[key] < 0)) throw new Error(`${path}: invalid ${key}`);
    if (numeric && !["number", "integer"].includes(schema.type) || key.endsWith("Length") && schema.type !== "string" || key === "maxItems" && schema.type !== "array") throw new Error(`${path}: ${key} does not apply to ${schema.type}`);
  }
  if (schema.minimum > schema.maximum || schema.minLength > schema.maxLength) throw new Error(`${path}: inverted limits`);
  if (schema.enum !== void 0 && (!Array.isArray(schema.enum) || !schema.enum.length)) throw new Error(`${path}: enum must contain values`);
  for (const value of schema.enum || []) assertValue({ ...schema, enum: void 0 }, value, `${path}.enum`);
}
function assertValue(schema, value, path = "value", depth = 0) {
  if (depth > 32) throw new Error(`${path}: nesting limit exceeded`);
  const fail = (reason) => {
    throw new Error(`${path}: ${reason}`);
  };
  if (schema.enum && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) fail("not in enum");
  switch (schema.type) {
    case "object":
      if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail("expected object");
      for (const key of schema.required) if (!Object.hasOwn(value, key)) fail(`missing ${key}`);
      for (const [key, item] of Object.entries(value)) {
        if (reserved.has(key)) fail(`reserved property ${key}`);
        if (Object.hasOwn(schema.properties, key)) assertValue(schema.properties[key], item, `${path}.${key}`, depth + 1);
        else if (!schema.additionalProperties) fail(`unknown property ${key}`);
        else assertJson(item, `${path}.${key}`, depth + 1);
      }
      break;
    case "array":
      if (!Array.isArray(value)) fail("expected array");
      if (schema.maxItems !== void 0 && value.length > schema.maxItems) fail("too many items");
      value.forEach((item, i) => assertValue(schema.items, item, `${path}[${i}]`, depth + 1));
      break;
    case "string":
      if (typeof value !== "string") fail("expected string");
      if (schema.minLength !== void 0 && value.length < schema.minLength || schema.maxLength !== void 0 && value.length > schema.maxLength) fail("invalid length");
      break;
    case "number":
    case "integer":
      if (typeof value !== "number" || !Number.isFinite(value) || schema.type === "integer" && !Number.isInteger(value)) fail(`expected ${schema.type}`);
      if (schema.minimum !== void 0 && value < schema.minimum || schema.maximum !== void 0 && value > schema.maximum) fail("outside range");
      break;
    case "boolean":
      if (typeof value !== "boolean") fail("expected boolean");
      break;
    case "null":
      if (value !== null) fail("expected null");
      break;
    default:
      fail("unsupported type");
  }
  return value;
}
function assertJson(value, path, depth) {
  if (depth > 32) throw new Error(`${path}: nesting limit exceeded`);
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertJson(item, `${path}[${i}]`, depth + 1));
    return;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [key, item] of Object.entries(value)) {
      if (reserved.has(key)) throw new Error(`${path}: reserved field`);
      assertJson(item, `${path}.${key}`, depth + 1);
    }
    return;
  }
  throw new Error(`${path}: expected JSON data`);
}
function assertContracts(contract2) {
  if (contract2.schemaVersion !== 1 || !contract2.description?.trim()) throw new Error("Contract needs schemaVersion 1 and a description");
  const sections = ["models", "rpc", "tools", "commands", "actions", "events", "storage", "checkpoints"];
  for (const key of Object.keys(contract2)) if (!["schemaVersion", "description", ...sections].includes(key)) throw new Error(`Unknown contract section ${key}`);
  for (const section of sections) if (!contract2[section] || typeof contract2[section] !== "object" || Array.isArray(contract2[section])) throw new Error(`Declare ${section}, using {} when unused`);
  for (const [name, schema] of Object.entries(contract2.models)) assertSchema(schema, `models.${name}`);
  for (const section of sections.slice(1)) for (const [name, entry] of Object.entries(contract2[section])) {
    if (!entry.description?.trim()) throw new Error(`${section}.${name}: description required`);
    const fields = ["rpc", "tools", "commands", "actions"].includes(section) ? ["input", "output"] : ["model"];
    for (const key of fields) if (typeof entry[key] !== "string" || !Object.hasOwn(contract2.models, entry[key])) throw new Error(`${section}.${name}.${key}: unknown model`);
    if (["storage", "checkpoints"].includes(section) && (!Number.isSafeInteger(entry.version) || entry.version < 1 || !entry.scope?.trim())) throw new Error(`${section}.${name}: positive version and scope required`);
    if (section === "events" && !["caller", "plugin"].includes(entry.audience)) throw new Error(`${section}.${name}: declare audience`);
    const allowed = ["description", ...fields, ...["storage", "checkpoints"].includes(section) ? ["version", "scope"] : section === "events" ? ["audience"] : []];
    for (const key of Object.keys(entry)) if (!allowed.includes(key)) throw new Error(`${section}.${name}: unknown property ${key}`);
  }
  return contract2;
}
function validateModel(contract2, name, value) {
  if (!Object.hasOwn(contract2.models, name)) throw new Error(`Unknown model ${name}`);
  return assertValue(contract2.models[name], value, name);
}
function registerRpc(ctx, contract2, name, handler) {
  const definition = Object.hasOwn(contract2.rpc, name) ? contract2.rpc[name] : void 0;
  if (!definition) throw new Error(`RPC ${name} must be declared in contracts/plugin.json`);
  return ctx.extensions.rpc.register(name, async (input, run3) => {
    validateModel(contract2, definition.input, input);
    return validateModel(contract2, definition.output, await handler(input, run3));
  });
}

// src/server/index.mjs
import { readFile as readText } from "node:fs/promises";

// src/server/repo.mjs
var import_yaml = __toESM(require_dist(), 1);
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile, readdir, rename, stat, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";

// src/server/text.mjs
import { createHash } from "node:crypto";
var sha256 = (text2) => createHash("sha256").update(String(text2), "utf8").digest("hex");
var BODY_MAX_CHARS = 6e5;
var HEADING_RE = /^#{1,6}\s/;
function paragraphs(body) {
  const out = [];
  const re = /(?:^|\n)([^\n]*\S[^\n]*(?:\n[^\n]*\S[^\n]*)*)/g;
  let m;
  let n = 0;
  while (m = re.exec(body)) {
    const text2 = m[1];
    const start = m.index + (m[0].length - text2.length);
    const heading = HEADING_RE.test(text2);
    out.push({ n: heading ? 0 : ++n, heading, start, end: start + text2.length, text: text2 });
  }
  return out;
}
function numbered(body) {
  return paragraphs(body).map((p) => `${p.heading ? "[标题]" : `[${p.n}]`} ${p.text}`).join("\n\n");
}
function occurrences(body, quote) {
  const hits = [];
  if (!quote) return hits;
  let i = body.indexOf(quote);
  while (i !== -1) {
    hits.push(i);
    i = body.indexOf(quote, i + 1);
  }
  return hits;
}
function unique(body, quote) {
  const hits = occurrences(body, quote);
  if (!hits.length) return { error: "anchor_not_found" };
  if (hits.length === 1) return { index: hits[0] };
  return { error: "anchor_ambiguous" };
}
function locate(body, quote, para) {
  const hits = occurrences(body, quote);
  if (!hits.length) return { error: "anchor_not_found" };
  if (hits.length === 1) return { index: hits[0] };
  const p = para > 0 ? paragraphs(body).find((x) => x.n === para) : null;
  const inside = p ? hits.filter((i) => i >= p.start && i + quote.length <= p.end) : [];
  if (inside.length === 1) return { index: inside[0] };
  return { error: "anchor_ambiguous" };
}
function locateInRound({ base, body, accepted = [], item }) {
  if (typeof base !== "string") return unique(body, item.quote);
  const target = locate(base, item.quote, item.para);
  if (target.error) return unique(body, item.quote);
  const edits = [];
  const appends = [];
  for (const a of accepted) {
    if (a.quote === "") {
      appends.push(a);
      continue;
    }
    const at = locate(base, a.quote, a.para);
    if (at.error) return unique(body, item.quote);
    edits.push({ start: at.index, end: at.index + a.quote.length, after: String(a.after) });
  }
  edits.sort((x, y) => x.start - y.start);
  let expected = "";
  let last = 0;
  for (const e of edits) {
    if (e.start < last) return unique(body, item.quote);
    expected += base.slice(last, e.start) + e.after;
    last = e.end;
  }
  expected += base.slice(last);
  for (const a of appends) expected = applyAt(expected, a, -1).body;
  if (expected !== body) return unique(body, item.quote);
  const start = target.index;
  const end = start + item.quote.length;
  if (edits.some((e) => start < e.end && e.start < end)) return { error: "anchor_not_found" };
  const shift = edits.filter((e) => e.end <= start).reduce((n, e) => n + e.after.length - (e.end - e.start), 0);
  const index = start + shift;
  if (body.slice(index, index + item.quote.length) !== item.quote) return { error: "anchor_not_found" };
  return { index };
}
function paraAt(body, index) {
  const p = paragraphs(body).find((x) => index >= x.start && index < x.end);
  return p ? p.n : -1;
}
function relocate(body, quote, para) {
  if (!quote) return { error: "anchor_not_found" };
  const p = para > 0 ? paragraphs(body).find((x) => x.n === para) : null;
  if (p) {
    const i = p.text.indexOf(quote);
    if (i !== -1 && p.text.indexOf(quote, i + 1) === -1) return { index: p.start + i, para };
  }
  const hits = occurrences(body, quote);
  if (hits.length === 1) return { index: hits[0], para: Math.max(0, paraAt(body, hits[0])) };
  return { error: hits.length ? "anchor_ambiguous" : "anchor_not_found" };
}
function applyAt(body, item, index) {
  if (item.quote === "") {
    const add = String(item.after).replace(/^\n+|\n+$/g, "");
    if (!add) return { body };
    const trimmed = body.replace(/\s+$/, "");
    return { body: trimmed ? `${trimmed}

${add}
` : `${add}
` };
  }
  return { body: body.slice(0, index) + item.after + body.slice(index + item.quote.length) };
}
function beijingDate(date = /* @__PURE__ */ new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  return { year: parts.year, month: parts.month, day: parts.day };
}
function slugify(title) {
  const s2 = String(title).normalize("NFC").replace(/[\\/:*?"<>|#%{}^~[\]`'.,;!@$&=+]/g, " ").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return (s2 || "untitled").slice(0, 40).replace(/-$/, "");
}
var NO_TOOLS_PACK_ROOM = 2e3;
var NO_TOOLS_FULL_HINT = "宿主 Hermes 的 MCP 恢复后改走工具模式即可读全文";
function noToolsBody(body, room, act = "提修改") {
  const paras = paragraphs(body);
  if (!paras.length) return { text: "【正文】（正文为空：要起草就用 quote 为空字符串、para 为 0 的修改在文末追加初稿）", cut: false, n: 0 };
  const lines = paras.map((p) => `${p.heading ? "[标题]" : `[${p.n}]`} ${p.text}`);
  const full = lines.join("\n\n");
  const head = "【正文】（带段号）";
  if (head.length + 1 + full.length <= room) return { text: `${head}
${full}`, cut: false, n: paras.filter((p) => !p.heading).length };
  const note = (n2) => `【正文】（带段号；正文过长只给了前 ${n2} 段，后面的段落没有下发，不要对它们${act}；${NO_TOOLS_FULL_HINT}）`;
  let used = 0, k = 0;
  const budget = room - note(99999).length - 1;
  while (k < lines.length && used + (k ? 2 : 0) + lines[k].length <= budget) {
    used += (k ? 2 : 0) + lines[k].length;
    k++;
  }
  if (!k) {
    const first = lines[0].slice(0, Math.max(0, budget - 1));
    const lead = `【正文】（带段号；正文过长，只给了${paras[0].heading ? "标题行" : "第 1 段"}的开头 ${first.length} 字，其余没有下发；${NO_TOOLS_FULL_HINT}）`;
    return { text: `${lead}
${first}…`, cut: true, n: 0 };
  }
  const n = paras.slice(0, k).filter((p) => !p.heading).length;
  return { text: `${note(n)}
${lines.slice(0, k).join("\n\n")}`, cut: true, n };
}

// src/server/repo.mjs
var DEFAULT_ROOT = "~/Documents/gongwen-desk-drafts";
var STAGES = ["new", "draft", "verify", "polish", "frozen", "archived"];
var PROPOSE_STAGES = ["new", "draft", "polish"];
var ATTACH_FALLBACK_MAX_BYTES = 14e5;
var ASSET_PATH_RE = /^assets\/[^\/\\]+\.(png|jpe?g|gif|bmp)$/i;
var ASSET_MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp" };
function sniffImage(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 2303741511) return "png";
  if (buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255) return "jpg";
  if (buf.length >= 6 && buf.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (buf.length >= 2 && buf.toString("latin1", 0, 2) === "BM") return "bmp";
  return "";
}
var ATTACH_CONVERT_EXTS = ["docx", "doc", "pdf", "xlsx", "pptx", "rtf", "odt"];
var AGENTS = ["ekko", "hermes", "dsh"];
var BIND_AGENTS = ["hermes", "dsh"];
var FROZEN_WAY_ON = "定稿即冻结，没有解冻；要再改，请在写作台点「另起新稿」，以这份定稿为底生成一篇新稿，在新稿里改";
var REFUSAL_MARK = {
  frozen: "【已定稿，修改未提交】",
  verify: "【核实阶段，修改未提交】",
  stale: "【正文已变化，修改未提交】",
  anchor: "【原文对不上，修改未提交】",
  role: "【只读角色，修改未提交】"
};
var isFrozen = (meta) => meta.stage === "frozen" || meta.stage === "archived";
var ID_RE = /^\d{4}-\d{2}-\d{2}-[^/\\\0]{1,100}$/;
var GIT_IDENTITY = ["-c", "user.name=gongwen-desk", "-c", "user.email=gongwen-desk@localhost", "-c", "commit.gpgsign=false"];
var DeskError = class extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
};
function resolveRoot(configured) {
  const raw = String(configured || "").trim() || DEFAULT_ROOT;
  const expanded = raw === "~" ? homedir() : raw.startsWith("~/") ? join(homedir(), raw.slice(2)) : raw;
  return resolve(expanded);
}
function run(cmd, args, { cwd, input, timeout = 6e4, signal } = {}) {
  return new Promise((ok, fail) => {
    const child = execFile(cmd, args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024, signal, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = String(stderr || "");
        fail(error);
      } else ok(String(stdout));
    });
    if (input !== void 0) child.stdin.end(input);
  });
}
var nowIso = () => (/* @__PURE__ */ new Date()).toISOString();
var str = (v) => v === null || v === void 0 ? "" : String(v);
var agentOf = (meta) => AGENTS.includes(meta?.agent) ? meta.agent : str(meta?.session_id) ? "ekko" : "hermes";
function agentSessions(meta) {
  const raw = meta?.agent_sessions && typeof meta.agent_sessions === "object" && !Array.isArray(meta.agent_sessions) ? meta.agent_sessions : {};
  const out = {};
  for (const a of AGENTS) if (typeof raw[a] === "string" && raw[a]) out[a] = raw[a];
  const current = str(meta?.session_id);
  if (current && !out[agentOf(meta)]) out[agentOf(meta)] = current;
  return out;
}
async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, file);
}
var DraftRepo = class _DraftRepo {
  constructor(root) {
    this.root = resolveRoot(root);
    this.queue = Promise.resolve();
    this.ready = null;
  }
  /** Serialize every mutation so Git commits never interleave. */
  exclusive(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {
    });
    return next;
  }
  git(args, opts = {}) {
    return run("git", [...GIT_IDENTITY, ...args], { cwd: this.root, ...opts });
  }
  async ensure() {
    if (this.initDone && !(existsSync(join(this.root, ".git")) && existsSync(join(this.root, "docs")))) {
      this.ready = null;
      this.initDone = false;
    }
    if (!this.ready) this.ready = (async () => {
      await mkdir(join(this.root, "docs"), { recursive: true });
      if (!existsSync(join(this.root, ".git"))) {
        await this.git(["init", "-q"]);
        await writeAtomic(join(this.root, ".gitignore"), ".DS_Store\n*.tmp-*\n");
        await writeAtomic(join(this.root, "README.md"), "# 公文写作台 稿件仓库\n\n由公文写作台插件维护。每篇稿一个目录：docs/YYYY/MM/<id>/，正文只有 draft.md。\n");
        await this.git(["add", "-A"]);
        await this.git(["commit", "-q", "-m", "初始化稿件仓库"]);
      }
      this.initDone = true;
    })().catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }
  dirOf(id) {
    if (typeof id !== "string" || !ID_RE.test(id) || id.includes("..")) throw new DeskError("invalid_input", `稿件 ID 不合法：${String(id).slice(0, 60)}`);
    return join(this.root, "docs", id.slice(0, 4), id.slice(5, 7), id);
  }
  relOf(id) {
    return join("docs", id.slice(0, 4), id.slice(5, 7), id);
  }
  async commit(paths, message) {
    await this.git(["add", "-A", "--", ...paths]);
    const staged = await this.git(["diff", "--cached", "--name-only", "--", ...paths]);
    if (!staged.trim()) return "";
    await this.git(["commit", "-q", "-m", message, "--", ...paths]);
    return (await this.git(["rev-parse", "HEAD"])).trim();
  }
  async readMeta(id) {
    const dir = this.dirOf(id);
    let text2;
    try {
      text2 = await readFile(join(dir, "meta.yaml"), "utf8");
    } catch {
      throw new DeskError("not_found", `找不到稿件 ${id}`);
    }
    return import_yaml.default.parse(text2) || {};
  }
  async writeMeta(id, meta) {
    meta.updated_at = nowIso();
    await writeAtomic(join(this.dirOf(id), "meta.yaml"), import_yaml.default.stringify(meta));
  }
  async readBody(id) {
    try {
      return await readFile(join(this.dirOf(id), "draft.md"), "utf8");
    } catch {
      throw new DeskError("not_found", `找不到稿件 ${id} 的正文`);
    }
  }
  /** Public meta view matching the docMeta contract. */
  view(meta, id) {
    return {
      id,
      title: str(meta.title),
      preset: str(meta.preset || "blank"),
      project: str(meta.project),
      stage: STAGES.includes(meta.stage) ? meta.stage : "draft",
      start_mode: ["brief", "outline", "import", "fork"].includes(meta.start_mode) ? meta.start_mode : "import",
      brief: str(meta.brief),
      session_id: str(meta.session_id),
      agent: agentOf(meta),
      agent_sessions: agentSessions(meta),
      body_hash: str(meta.body_hash),
      created_at: str(meta.created_at),
      updated_at: str(meta.updated_at),
      frozen_at: str(meta.frozen?.at),
      frozen_commit: str(meta.frozen?.commit),
      forked_from: str(meta.forked_from?.id),
      forked_from_commit: str(meta.forked_from?.commit),
      path: this.dirOf(id),
      ...meta.archived?.at ? { archived_at: str(meta.archived.at), archived_commit: str(meta.archived.commit) } : {}
    };
  }
  async create({ title, preset = "blank", start_mode, brief, import_markdown, import_name, origin }) {
    await this.ensure();
    return this.exclusive(async () => {
      const body = start_mode === "import" ? String(import_markdown || "") : "";
      if (body.length > BODY_MAX_CHARS) throw new DeskError("too_large", `正文超过 ${BODY_MAX_CHARS} 字符`);
      const { year, month, day } = beijingDate();
      const base = `${year}-${month}-${day}-${slugify(title)}`;
      let id = base;
      for (let i = 2; existsSync(this.dirOf(id)); i++) id = `${base}-${i}`;
      const dir = this.dirOf(id);
      for (const sub of ["changes", "review", "assets", "origin", "out"]) {
        await mkdir(join(dir, sub), { recursive: true });
        await writeFile(join(dir, sub, ".gitkeep"), "");
      }
      await writeAtomic(join(dir, "draft.md"), body);
      await writeAtomic(join(dir, "sources.yaml"), "[]\n");
      if (start_mode === "import") {
        const name = slugify(String(import_name || "import.md").replace(/\.[^.]+$/, "")) + (String(import_name || "").match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || ".md");
        if (origin) await writeFile(join(dir, "origin", name), origin);
        else await writeAtomic(join(dir, "origin", name), body);
      }
      const at = nowIso();
      const meta = {
        id,
        title,
        preset,
        project: "",
        stage: start_mode === "import" ? "draft" : "new",
        start_mode,
        brief: brief || "",
        session_id: "",
        verify_session_id: "",
        body_hash: sha256(body),
        created_at: at,
        updated_at: at,
        gates: { verify: { passed_at: null, body_hash: null }, polish: { passed_at: null, body_hash: null }, check: { passed_at: null, body_hash: null } },
        frozen: { at: null, commit: null },
        overrides: {}
      };
      await writeAtomic(join(dir, "meta.yaml"), import_yaml.default.stringify(meta));
      const commit = await this.commit([this.relOf(id)], `新建：${title}`);
      return { id, commit };
    });
  }
  async list({ stage, limit = 50, cursor } = {}) {
    await this.ensure();
    const items = [];
    const docs = join(this.root, "docs");
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id)) continue;
      try {
        const meta = await this.readMeta(id);
        const v = this.view(meta, id);
        if (stage && v.stage !== stage) continue;
        const rounds = await this.rounds(id);
        const pending = rounds.reduce((n, r) => n + r.items.filter((i) => i.status === "pending").length, 0);
        items.push({ id, title: v.title, preset: v.preset, stage: v.stage, updated_at: v.updated_at, pending, project: v.project, ...v.frozen_at ? { frozen_at: v.frozen_at } : {}, ...v.archived_at ? { archived_at: v.archived_at } : {} });
      } catch {
      }
    }
    items.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
    const start = Math.max(0, Number.parseInt(cursor || "0", 10) || 0);
    const page = items.slice(start, start + limit);
    const out = { items: page, root: this.root };
    if (start + limit < items.length) out.next = String(start + limit);
    return out;
  }
  async get(id) {
    await this.ensure();
    const meta = await this.readMeta(id);
    const body = await this.readBody(id);
    const rounds = await this.rounds(id);
    return { meta: this.view(meta, id), body, body_hash: sha256(body), pending_changes: rounds.filter((r) => r.items.some((i) => i.status === "pending" || i.status === "blocked" && !i.decided_at)) };
  }
  async save(id, body, baseHash) {
    await this.ensure();
    if (String(body).length > BODY_MAX_CHARS) throw new DeskError("too_large", `正文超过 ${BODY_MAX_CHARS} 字符`);
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", FROZEN_WAY_ON);
      const current = await this.readBody(id);
      const hash = sha256(current);
      if (baseHash !== hash) return { status: "conflict", body_hash: hash, commit: "", stage: meta.stage, stale_items: 0 };
      if (body === current) return { status: "unchanged", body_hash: hash, commit: "", stage: meta.stage, stale_items: 0 };
      await writeAtomic(join(this.dirOf(id), "draft.md"), body);
      meta.body_hash = sha256(body);
      if (meta.stage === "new" || meta.stage === "verify") meta.stage = "draft";
      const stale = await this.markStale(id, body);
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `保存：${meta.title}`);
      return { status: "saved", body_hash: meta.body_hash, commit, stage: meta.stage, stale_items: stale };
    });
  }
  /**
   * The body a round was proposed against, looked up by its sha256 in this draft's Git history
   * (every write to draft.md is committed). Returns null when it cannot be found, which makes
   * locateInRound fall back to unique quotes only. `cache` maps base_hash → body for one call.
   */
  async baseBody(id, round2, body, cache = /* @__PURE__ */ new Map()) {
    if (sha256(body) === round2.base_hash) return body;
    if (cache.has(round2.base_hash)) return cache.get(round2.base_hash);
    let found = null;
    try {
      const rel = `${this.relOf(id)}/draft.md`.split("\\").join("/");
      const shas = (await this.git(["log", "-n", "200", "--format=%H", "--", rel])).split("\n").filter(Boolean);
      for (const commit of shas) {
        const text2 = await this.git(["show", `${commit}:${rel}`]);
        if (sha256(text2) === round2.base_hash) {
          found = text2;
          break;
        }
      }
    } catch {
      found = null;
    }
    cache.set(round2.base_hash, found);
    return found;
  }
  /** Items of a round already written to the body, in the order they were applied. */
  static acceptedOf(round2) {
    return round2.items.filter((i) => i.status === "accepted").sort((a, b) => a.decided_at.localeCompare(b.decided_at));
  }
  /** Mark pending items that no longer locate exactly as stale. Caller holds the lock. */
  async markStale(id, body) {
    let count = 0;
    const cache = /* @__PURE__ */ new Map();
    for (const r of await this.rounds(id)) {
      if (!r.items.some((i) => i.status === "pending" && i.quote !== "")) continue;
      const base = await this.baseBody(id, r, body, cache);
      const accepted = _DraftRepo.acceptedOf(r);
      let dirty = false;
      for (const item of r.items) {
        if (item.status !== "pending" || item.quote === "") continue;
        if (locateInRound({ base, body, accepted, item }).error) {
          item.status = "stale";
          item.decided_at = nowIso();
          dirty = true;
          count++;
        }
      }
      if (dirty) await this.writeRound(id, r);
    }
    return count;
  }
  async history(id) {
    await this.ensure();
    this.dirOf(id);
    const out = await this.git(["log", "-n", "200", "--format=%H%x1f%cI%x1f%s", "--", this.relOf(id)]);
    return { versions: out.split("\n").filter(Boolean).map((line) => {
      const [commit, at, note] = line.split("");
      return { commit, at, note: str(note).slice(0, 500) };
    }) };
  }
  /**
   * #28 改标题：只改 meta.yaml 的 title 并提交「改标题：旧 → 新」；稿件 ID 与目录名不变（会话绑定、forked_from、
   * 稿库索引、Git 历史都按 ID / 目录认稿，改目录会断开它们）。标题去首尾空白、截 200 字；空白拒绝（invalid_input）；
   * 与原标题相同不提交（status=unchanged）。定稿 / 归档稿同样可改：R5 锁的是 draft.md，标题不是正文——
   * 改 title 不动 body_hash，闸门按 body_hash 判定仍有效，changes/ 不动；定稿时还叫「未命名稿」的稿要靠它修出件文件名。
   */
  async rename(id, title) {
    await this.ensure();
    const next = String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!next) throw new DeskError("invalid_input", "标题不能为空");
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      const prev = str(meta.title);
      if (prev === next) return { status: "unchanged", meta: this.view(meta, id), commit: "" };
      meta.title = next;
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `改标题：${prev || "（无标题）"} → ${next}`);
      return { status: "renamed", meta: this.view(meta, id), commit };
    });
  }
  /**
   * #25 gateCheck(meta, body, to) → 缺闸说明（''＝放行）：在写锁里、按当前正文判定闸门（设计 §8、§9.2「不满足闸门时返回缺哪一道」）。
   */
  async setStage(id, to, { gateCheck } = {}) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `阶段不能回退。${FROZEN_WAY_ON}`);
      if (!["draft", "verify", "polish"].includes(to)) throw new DeskError("invalid_input", `不支持的目标阶段 ${to}`);
      const missing = gateCheck ? await gateCheck(meta, await this.readBody(id), to) : "";
      if (missing) throw new DeskError("gate_required", missing);
      meta.stage = to;
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `阶段：${meta.title} → ${to}`);
      return { meta: this.view(meta, id), commit };
    });
  }
  async freeze(id, { gateCheck } = {}) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `已经定稿。${FROZEN_WAY_ON}`);
      const body = await this.readBody(id);
      const missing = gateCheck ? await gateCheck(meta, body, "frozen") : "";
      if (missing) throw new DeskError("gate_required", missing);
      meta.stage = "frozen";
      meta.body_hash = sha256(body);
      meta.frozen = { at: nowIso(), commit: null };
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `定稿冻结：${meta.title}`);
      meta.frozen.commit = commit;
      await this.writeMeta(id, meta);
      await this.commit([this.relOf(id)], `定稿冻结记录：${meta.title}`);
      return { meta: this.view(meta, id), commit };
    });
  }
  /**
   * #26 归档（设计 §8.1 状态机 frozen → archived）：只有已定稿（frozen）的稿能归档；归档不改正文、不改 changes/，
   * 只把 meta.stage 改成 archived 并记 archived.{at, commit}，两次提交（与 freeze 同样先提交再记下提交号）。
   * 没有「解档」：归档后与冻结稿一样只读（isFrozen 判 frozen || archived），要再改只能另起新稿（doc.fork）。
   * 冻结时记录的正文哈希对不上（有人手改了 draft.md）时拒绝归档，不把被改过的正文封存进归档。
   */
  async archive(id, { project } = {}) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (meta.stage === "archived") throw new DeskError("archived", "这篇稿已经归档。归档稿只读，没有解档；要再改，请点「另起新稿」");
      if (meta.stage !== "frozen") throw new DeskError("not_frozen", "只有已定稿的稿件才能归档：先「定稿」，再归档");
      const body = await this.readBody(id);
      if (meta.body_hash && sha256(body) !== meta.body_hash) throw new DeskError("conflict", "定稿正文与冻结时的记录不一致，已拒绝归档；请检查稿件仓库");
      if (typeof project === "string") meta.project = project.trim().slice(0, 200);
      meta.stage = "archived";
      meta.archived = { at: nowIso(), commit: null };
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `归档：${meta.title}`);
      meta.archived.commit = commit;
      await this.writeMeta(id, meta);
      await this.commit([this.relOf(id)], `归档记录：${meta.title}`);
      return { meta: this.view(meta, id), commit };
    });
  }
  /**
   * #54 删除稿件：任何阶段（draft / frozen / archived）都能删——R5 的冻结锁的是正文，不是「不许删」。
   * 只动该稿目录 docs/YYYY/MM/<id>/，一次提交「删除稿件：<标题>」（pathspec 只含该目录，目录外的未提交改动不会被带进去）。
   * 没有回收站、没有软删除：恢复靠 Git 历史（git checkout <删除提交>^ -- docs/YYYY/MM/<id>）。
   * 做法：先把整个目录挪进 .git/ 下的临时位置（不在工作区、git status 看不到），再按路径提交删除；
   * 提交失败就把索引复位、目录原样挪回（逐字节，连未跟踪的文件一起），HEAD 不变，再把原错误抛给调用方。
   * 成功后才真删临时目录。稿不存在（目录或 meta.yaml 没了）返回 not_found。
   */
  async remove(id) {
    await this.ensure();
    const dir = this.dirOf(id);
    return this.exclusive(async () => {
      if (!existsSync(join(dir, "meta.yaml"))) throw new DeskError("not_found", "这篇稿已经不在文稿库里");
      const meta = await this.readMeta(id);
      const title = str(meta.title) || id;
      const rel = this.relOf(id);
      const parked = join(this.root, ".git", `gongwen-delete-${process.pid}-${Date.now()}`);
      await rename(dir, parked);
      let commit;
      try {
        commit = await this.commit([rel], `删除稿件：${title}`);
      } catch (error) {
        try {
          await this.git(["reset", "-q", "--", rel]);
        } catch {
        }
        await rename(parked, dir);
        throw error;
      }
      await rm(parked, { recursive: true, force: true });
      return { id, title, commit };
    });
  }
  /**
   * R5 / design §9.2 doc.fork: start a new draft on top of a frozen one. The source is only read
   * (its directory, meta and history stay untouched); the new draft gets the frozen body, a fresh
   * stage (draft), no conversation and no change rounds, and remembers where it came from.
   */
  async fork(id, title) {
    await this.ensure();
    return this.exclusive(async () => {
      const src = await this.readMeta(id);
      if (!isFrozen(src)) throw new DeskError("not_frozen", "只有已定稿的稿件需要另起新稿；未定稿的稿直接在原稿上改");
      const body = await this.readBody(id);
      if (src.body_hash && sha256(body) !== src.body_hash) throw new DeskError("conflict", "定稿正文与冻结时的记录不一致，已拒绝另起新稿；请检查稿件仓库");
      const newTitle = String(title || "").trim().slice(0, 200) || `${str(src.title)}（新稿）`;
      const { year, month, day } = beijingDate();
      const base = `${year}-${month}-${day}-${slugify(newTitle)}`;
      let newId = base;
      for (let i = 2; existsSync(this.dirOf(newId)); i++) newId = `${base}-${i}`;
      const dir = this.dirOf(newId);
      for (const sub of ["changes", "review", "assets", "origin", "out"]) {
        await mkdir(join(dir, sub), { recursive: true });
        await writeFile(join(dir, sub, ".gitkeep"), "");
      }
      await writeAtomic(join(dir, "draft.md"), body);
      let sources = "[]\n";
      try {
        sources = await readFile(join(this.dirOf(id), "sources.yaml"), "utf8");
      } catch {
      }
      await writeAtomic(join(dir, "sources.yaml"), sources);
      const at = nowIso();
      const fromCommit = str(src.frozen?.commit);
      const meta = {
        id: newId,
        title: newTitle,
        preset: str(src.preset || "blank"),
        project: str(src.project),
        stage: "draft",
        start_mode: "fork",
        // brief is the source's 起稿要求 (start_mode brief/outline); a fork starts from a finished body,
        // so the old request is not carried over — it would read as "draft this again". forked_from keeps the trail.
        brief: "",
        session_id: "",
        verify_session_id: "",
        body_hash: sha256(body),
        created_at: at,
        updated_at: at,
        gates: { verify: { passed_at: null, body_hash: null }, polish: { passed_at: null, body_hash: null }, check: { passed_at: null, body_hash: null } },
        frozen: { at: null, commit: null },
        overrides: {},
        forked_from: { id, commit: fromCommit || null }
      };
      await writeAtomic(join(dir, "meta.yaml"), import_yaml.default.stringify(meta));
      const commit = await this.commit([this.relOf(newId)], `另起新稿：${newTitle}（底稿 ${id}${fromCommit ? ` @ ${fromCommit.slice(0, 7)}` : ""}）`);
      return { id: newId, commit, from: id, from_commit: fromCommit };
    });
  }
  /** 把 agent 的会话设为本稿当前绑定会话（session_id/agent），并记入 agent_sessions；一次提交。 */
  async bindSession(id, sessionId, agent = "hermes") {
    if (!BIND_AGENTS.includes(agent)) throw new DeskError("invalid_input", agent === "ekko" ? "内置 Ekko 已从写作台卸载，不再为它绑定会话" : `未知的执行 Agent：${agent}`);
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      const sessions = agentSessions(meta);
      const fresh = sessions[agent] !== sessionId;
      sessions[agent] = sessionId;
      meta.session_id = sessionId;
      meta.agent = agent;
      meta.agent_sessions = sessions;
      await this.writeMeta(id, meta);
      await this.commit([this.relOf(id)], fresh ? `绑定会话：${meta.title}（${agent}）` : `切换执行 Agent：${meta.title}（${agent}）`);
      return this.view(meta, id);
    });
  }
  /**
   * #21 本稿角色覆盖（meta.yaml overrides.roles.<role>）：value 为 {agent?, model?, fallback?}，null 清除该角色的覆盖。
   * 只改 meta.yaml，一次提交；已定稿的稿拒绝（定稿后不再对话改稿，覆盖没有意义）。返回新的 overrides.roles。
   */
  async setRoleOverride(id, role, value) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `本稿已定稿，不能再改本稿的模型分工。${FROZEN_WAY_ON}`);
      const overrides = meta.overrides && typeof meta.overrides === "object" && !Array.isArray(meta.overrides) ? meta.overrides : {};
      const roles = overrides.roles && typeof overrides.roles === "object" && !Array.isArray(overrides.roles) ? { ...overrides.roles } : {};
      if (value) roles[role] = value;
      else delete roles[role];
      meta.overrides = { ...overrides, roles };
      if (!Object.keys(roles).length) delete meta.overrides.roles;
      await this.writeMeta(id, meta);
      const what = value?.model?.model ? `${value.model.model}` : "恢复全局";
      const commit = await this.commit([this.relOf(id)], `本稿模型分工：${meta.title} · ${role} → ${what}`);
      return { roles: meta.overrides.roles || {}, commit };
    });
  }
  /**
   * #25 开核实：记下本稿的独立核实会话（meta.verify_session_id；起草会话 session_id / agent_sessions 不动），阶段转核实，一次提交。
   * 冻结稿拒绝（R5）。每次开核实都是新会话（设计 §5.2：核实与起草隔开；多轮复用不做）。
   */
  async startVerify(id, sessionId, tokenHash2 = "") {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `本稿已定稿，不再核实。${FROZEN_WAY_ON}`);
      meta.verify_session_id = sessionId;
      if (tokenHash2) meta.verify_token_sha256 = tokenHash2;
      meta.stage = "verify";
      await this.writeMeta(id, meta);
      const commit = await this.commit([this.relOf(id)], `开核实：${meta.title}（核实会话 ${sessionId}）`);
      return { meta: this.view(meta, id), commit };
    });
  }
  /**
   * #14: clear a binding whose host session no longer exists, so the chat column starts empty and the next
   * chat.prepare creates (and archives) a fresh session. Only clears when the draft still refers to
   * `staleId` (a concurrent rebind wins); returns the current view either way. Touches meta.yaml only.
   */
  /** #45 reason：提交说明的开头（默认「解绑失效会话」；模式切换重开会话时为「模式切换重开会话」）。 */
  async unbindSession(id, staleId, reason = "解绑失效会话") {
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      const sessions = agentSessions(meta);
      const inMap = Object.values(sessions).includes(staleId);
      if (!staleId || meta.session_id !== staleId && !inMap) return this.view(meta, id);
      if (meta.session_id === staleId) meta.session_id = "";
      if (meta.agent_sessions !== void 0) meta.agent_sessions = Object.fromEntries(Object.entries(sessions).filter(([, v]) => v !== staleId));
      await this.writeMeta(id, meta);
      await this.commit([this.relOf(id)], `${reason}：${meta.title}（${staleId}）`);
      return this.view(meta, id);
    });
  }
  /**
   * #14: every draft bound to a host session, as `{id, title, session_id}`. Read-only: reads meta.yaml
   * only and does not initialise a missing repository (used by scripts/archive-sessions.mjs).
   */
  async boundSessions() {
    const out = [];
    const docs = join(this.root, "docs");
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id)) continue;
      try {
        const v = this.view(await this.readMeta(id), id);
        if (v.session_id) out.push({ id, title: v.title, session_id: v.session_id });
      } catch {
      }
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }
  /**
   * #11 chat attachments stored in the draft's origin/ (never draft.md) with one commit; returns paths
   * relative to the draft directory. Used when the host upload fails, and always for office documents:
   * with `convert(buffer, name) → markdown`, an ATTACH_CONVERT_EXTS file is converted and the Markdown is
   * written next to the original as `<file>.md` in the same commit. A failed or empty conversion still
   * keeps the original and reports `convert_error`. A frozen draft's directory is not written.
   */
  async attach(id, name, buffer, { convert } = {}) {
    await this.ensure();
    if (!buffer?.length) throw new DeskError("invalid_input", "附件为空");
    if (buffer.length > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError("too_large", `附件超过 ${ATTACH_FALLBACK_MAX_BYTES} 字节，无法存入稿件目录`);
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `附件未存入。${FROZEN_WAY_ON}`);
      const raw = String(name).split(/[\\/]/).pop();
      const ext = raw.match(/\.[A-Za-z0-9]{1,8}$/)?.[0]?.toLowerCase() || "";
      const stem = slugify(ext ? raw.slice(0, -ext.length) : raw);
      const dir = join(this.dirOf(id), "origin");
      await mkdir(dir, { recursive: true });
      let file = `${stem}${ext}`;
      for (let i = 2; existsSync(join(dir, file)); i++) file = `${stem}-${i}${ext}`;
      await writeFile(join(dir, file), buffer);
      const out = { path: `origin/${file}` };
      if (convert && ATTACH_CONVERT_EXTS.includes(ext.slice(1))) {
        try {
          const md = String(await convert(buffer, raw));
          if (!md.trim()) throw new Error("转换结果为空（扫描件或纯图片文档需要先 OCR）");
          await writeFile(join(dir, `${file}.md`), md, "utf8");
          out.markdown = `origin/${file}.md`;
        } catch (error) {
          out.convert_error = String(error?.message || error).replace(/^Error:\s*/, "").slice(0, 500);
        }
      }
      out.commit = await this.commit([this.relOf(id)], `附件：${meta.title} ← ${file}${out.markdown ? `（含 ${file}.md）` : ""}`);
      return out;
    });
  }
  /**
   * 正文配图：把一张图片存进该稿 assets/（正文里写 ![图注](assets/文件名)，出件脚本只认稿件目录内的相对路径）。
   * 只收 ASSET_EXTS 且文件头对得上的图片；同名且内容相同直接复用（不重复存、不提交）；同名不同内容加 -2、-3…。
   */
  async addAsset(id, name, buffer) {
    await this.ensure();
    if (!buffer?.length) throw new DeskError("invalid_input", "图片是空的");
    if (buffer.length > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError("too_large", `图片超过 ${ATTACH_FALLBACK_MAX_BYTES} 字节，无法存入稿件`);
    const kind = sniffImage(buffer);
    if (!kind) throw new DeskError("invalid_input", "不是可用的图片：只支持 PNG、JPG、GIF、BMP");
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `图片未存入。${FROZEN_WAY_ON}`);
      const raw = String(name).split(/[\\/]/).pop();
      const rawExt = raw.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] || "";
      const ext = `.${kind === "jpg" && rawExt.toLowerCase() === ".jpeg" ? "jpeg" : kind}`;
      const stem = slugify(rawExt ? raw.slice(0, -rawExt.length) : raw) || "图片";
      const dir = join(this.dirOf(id), "assets");
      await mkdir(dir, { recursive: true });
      let file = `${stem}${ext}`;
      for (let i = 2; existsSync(join(dir, file)); i++) {
        if ((await readFile(join(dir, file))).equals(buffer)) return { path: `assets/${file}`, bytes: buffer.length, reused: true, commit: "" };
        file = `${stem}-${i}${ext}`;
      }
      await writeFile(join(dir, file), buffer);
      const commit = await this.commit([this.relOf(id)], `图片：${meta.title} ← ${file}`);
      return { path: `assets/${file}`, bytes: buffer.length, reused: false, commit };
    });
  }
  /** 该稿 assets/ 下能进正文的图片（按文件名排序）。 */
  async listAssets(id) {
    await this.readMeta(id);
    const dir = join(this.dirOf(id), "assets");
    const out = [];
    for (const name of (await safeDir(dir)).sort()) {
      const path = `assets/${name}`;
      if (!ASSET_PATH_RE.test(path)) continue;
      try {
        const info = await stat(join(dir, name));
        if (info.isFile()) out.push({ path, bytes: info.size });
      } catch {
      }
    }
    return out;
  }
  /** 读回一张图片给稿纸显示；只接受 assets/<文件名>，不出稿件目录。 */
  async readAsset(id, path) {
    const p = String(path);
    if (!ASSET_PATH_RE.test(p) || p.includes("..")) throw new DeskError("invalid_input", `图片路径不合法：${p.slice(0, 120)}（只能是 assets/图片名）`);
    await this.readMeta(id);
    const file = join(this.dirOf(id), p);
    let info;
    try {
      info = await stat(file);
    } catch {
      throw new DeskError("not_found", `${p} 不存在`);
    }
    if (!info.isFile()) throw new DeskError("not_found", `${p} 不是文件`);
    if (info.size > ATTACH_FALLBACK_MAX_BYTES) throw new DeskError("too_large", `${p} 有 ${info.size} 字节，稿纸上显示不了（导出 Word 不受影响）`);
    const data = await readFile(file);
    return { path: p, bytes: data.length, media_type: ASSET_MIME[p.split(".").pop().toLowerCase()], data_base64: data.toString("base64") };
  }
  async rounds(id) {
    const dir = join(this.dirOf(id), "changes");
    const out = [];
    for (const name of (await safeDir(dir)).filter((n) => /^\d{3,}\.yaml$/.test(n)).sort()) {
      try {
        const r = import_yaml.default.parse(await readFile(join(dir, name), "utf8"));
        out.push(normalizeRound(r));
      } catch {
      }
    }
    return out.sort((a, b) => a.round - b.round);
  }
  async writeRound(id, round2) {
    const file = join(this.dirOf(id), "changes", `${String(round2.round).padStart(3, "0")}.yaml`);
    await writeAtomic(file, import_yaml.default.stringify(round2));
  }
  /** Assistant proposal: stage gate, stale base and anchor checks happen here, inside the tool. */
  /**
   * #25 guard(quote, after) → null | {blocked_by, reason}：润色阶段逐条过自动校验（设计 §8.3 第 1 条：数字、专名有变即拦截该条），
   * 被拦的条目照样写进本轮、status: blocked，不能接受。其他阶段不调用。
   */
  /** #45 via（可省略）：写在每条修改上的来源，no_tools = 无工具模式下页面从助手回复的文本格式解析出来的（change.adopt）；工具路径不传、条目不带该键。 */
  async propose(id, { base_hash, items, by = "assistant", byModel = null, guard = null, via = "" }) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) return { error: "stage_forbidden", stage: meta.stage, message: `${REFUSAL_MARK.frozen}本稿已定稿，正文锁定。${FROZEN_WAY_ON}。` };
      if (!PROPOSE_STAGES.includes(meta.stage)) return { error: "stage_forbidden", stage: meta.stage, message: `${REFUSAL_MARK.verify}核实阶段只出问题清单、不改稿。要改稿，请把阶段切回「起草」或「润色」。` };
      const body = await this.readBody(id);
      const hash = sha256(body);
      if (base_hash !== hash) return { error: "stale_base", message: `${REFUSAL_MARK.stale}正文在助手读取之后又改过，这轮修改要按最新正文重新提出。`, body_hash: hash };
      const problems = [];
      items.forEach((item, i) => {
        if (item.quote === "") return;
        const at = locate(body, item.quote, item.para);
        if (at.error) problems.push({ index: i + 1, error: at.error, quote: item.quote.slice(0, 80) });
      });
      if (problems.length) return { error: problems[0].error, message: `${REFUSAL_MARK.anchor}有 ${problems.length} 处原文在正文里找不到或不唯一，整轮修改没有写入。`, problems };
      const rounds = await this.rounds(id);
      const round2 = {
        round: (rounds.at(-1)?.round || 0) + 1,
        stage: meta.stage,
        by: String(by).slice(0, 200),
        base_hash: hash,
        created_at: nowIso(),
        // #21: 每条修改记下出自哪个角色/Agent/模型（byModel 为 null 时省略，旧条目同样没有该键）。
        items: items.map((item, i) => {
          const blocked2 = meta.stage === "polish" && guard ? guard(item.quote, item.after) : null;
          return { id: `c${i + 1}`, para: item.para, quote: item.quote, after: item.after, reason: item.reason, basis: item.basis || "", status: blocked2 ? "blocked" : "pending", decided_at: "", ...byModel ? { by: { ...byModel } } : {}, ...ITEM_VIA.includes(via) ? { via } : {}, ...blocked2 ? { blocked_by: blocked2.blocked_by, block_reason: blocked2.reason } : {} };
        })
      };
      await this.writeRound(id, round2);
      const blocked = round2.items.filter((i) => i.status === "blocked");
      const commit = await this.commit([this.relOf(id)], `修改提案：${meta.title} 第 ${round2.round} 轮（${round2.items.length} 条${blocked.length ? `，${blocked.length} 条被校验拦截` : ""}）`);
      return { round: round2.round, count: round2.items.length, commit, blocked: blocked.map((i) => ({ id: i.id, para: i.para, reason: i.block_reason })) };
    });
  }
  /**
   * #22 换模型重写落库（设计文档 §5.4）。页面用另一个模型把第 `para` 段（原文 `quote`）重写成 `after`，用户选了新版后
   * 走这里：不写正文（R1），只生成一轮只有一条的 pending 修改，`via: rewrite`，by 记实际使用的模型。
   * - 闸门与 propose 同一口径：冻结稿、非 PROPOSE_STAGES（核实）、当前角色不是 propose 一律拒绝（`refusal`，以 REFUSAL_MARK 开头）。
   * - 选段之后正文可能改过：按 relocate 重新定位（先段号、再全文唯一命中），都不行就把这条记成 stale 写入，不猜位置。
   * - `check` 为真时只做闸门与定位检查，不写任何文件（页面在调模型之前先问一次，免得白跑一次模型再被拒）。
   * @returns {{status:'refused', error, message} | {status:'ok'|'proposed'|'stale', para, round?, item_id?, commit?, message}}
   */
  /** #25 guard：与 propose 同一个润色拦截函数（index.mjs polishGuardFor）；润色阶段命中即记 blocked，不能接受。 */
  async proposeRewrite(id, { para, quote, after = "", byModel, permission = "propose", roleLabel = "", check = false, guard = null }) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      const refused = rewriteRefusal(meta, permission, roleLabel);
      if (refused) return { status: "refused", ...refused };
      const body = await this.readBody(id);
      const at = relocate(body, quote, para);
      if (check) {
        if (at.error) return { status: "stale", para, message: `${REWRITE_STALE_MSG}（${at.error === "anchor_ambiguous" ? "这段原文在正文里出现了不止一处" : "这段原文在正文里找不到"}）` };
        return { status: "ok", para: at.para, message: "可以换模型重写" };
      }
      if (!String(after).trim()) throw new DeskError("invalid_input", "新版是空的，没有写入");
      if (after === quote) throw new DeskError("invalid_input", "新版与原文一字不差，没有写入");
      const rounds = await this.rounds(id);
      const hash = sha256(body);
      const model = str(byModel?.model);
      const at2 = nowIso();
      const blocked = !at.error && meta.stage === "polish" && guard ? guard(quote, after) : null;
      const item = {
        id: "c1",
        para: at.error ? para : at.para,
        quote,
        after,
        reason: `换模型重写（${model || "未知模型"}）`,
        basis: "",
        status: at.error ? "stale" : blocked ? "blocked" : "pending",
        decided_at: at.error ? at2 : "",
        ...byModel ? { by: { ...byModel } } : {},
        via: "rewrite",
        ...blocked ? { blocked_by: blocked.blocked_by, block_reason: blocked.reason } : {}
      };
      const round2 = { round: (rounds.at(-1)?.round || 0) + 1, stage: meta.stage, by: `rewrite:${model || "unknown"}`.slice(0, 200), base_hash: hash, created_at: at2, items: [item] };
      await this.writeRound(id, round2);
      const commit = await this.commit([this.relOf(id)], at.error ? `换模型重写（失效）：${meta.title} 第 ${round2.round} 轮 · ${model || "未知模型"}` : `换模型重写${blocked ? "（被校验拦截）" : ""}：${meta.title} 第 ${round2.round} 轮 · 第 ${item.para} 段 · ${model || "未知模型"}`);
      if (at.error) return { status: "stale", para: item.para, round: round2.round, item_id: "c1", commit, message: `${REWRITE_STALE_MSG}，这条已记为失效、没有写入正文；请重新划选后再试。` };
      if (blocked) return { status: "blocked", para: item.para, round: round2.round, item_id: "c1", commit, message: `新版被自动校验拦截（${blocked.reason}）：润色不改事实，这条已记为「被拦截」，不能接受，正文没有改变。` };
      return { status: "proposed", para: item.para, round: round2.round, item_id: "c1", commit, message: `已生成第 ${round2.round} 轮修改（换模型重写 · ${model || "未知模型"}），在修改条上接受或拒绝。正文尚未改变。` };
    });
  }
  /**
   * #22 设置页「用量与采纳」：扫稿件仓库里每篇稿的 changes/*.yaml，按「模型 × 文体（meta.preset）」聚合条目状态。
   * 不另存统计账；每篇稿的计数按 meta.yaml 与 changes/*.yaml 的 (文件名, inode, 大小, mtime) 签名缓存在内存里，
   * 任一文件变化（写入都是原子改名，inode 必变）即重算该稿。by 缺失、是字符串（#21 之前的旧条目）或没有模型名的归「未知模型」。
   */
  async usage() {
    await this.ensure();
    if (!this.usageCache) this.usageCache = /* @__PURE__ */ new Map();
    const seen = /* @__PURE__ */ new Set();
    const rows = /* @__PURE__ */ new Map();
    let docs = 0;
    const docsDir = join(this.root, "docs");
    for (const y of await safeDir(docsDir)) for (const m of await safeDir(join(docsDir, y))) for (const id of await safeDir(join(docsDir, y, m))) {
      if (!ID_RE.test(id)) continue;
      const dir = join(docsDir, y, m, id);
      let sig;
      try {
        sig = await usageSignature(dir);
      } catch {
        continue;
      }
      seen.add(id);
      let entry = this.usageCache.get(id);
      if (!entry || entry.sig !== sig) {
        let preset = "blank";
        try {
          preset = str((await this.readMeta(id)).preset) || "blank";
        } catch {
          continue;
        }
        entry = { sig, counts: usageCounts(await this.rounds(id), preset) };
        this.usageCache.set(id, entry);
      }
      docs++;
      for (const [key, c] of entry.counts) {
        const row = rows.get(key) || { ...c, total: 0, accepted: 0, rejected: 0, pending: 0, stale: 0, rewrite: 0 };
        for (const k of ["total", "accepted", "rejected", "pending", "stale", "rewrite"]) row[k] += c[k];
        rows.set(key, row);
      }
    }
    for (const id of [...this.usageCache.keys()]) if (!seen.has(id)) this.usageCache.delete(id);
    const out = [...rows.values()].map((r) => r.accepted + r.rejected ? { ...r, rate: r.accepted / (r.accepted + r.rejected) } : r).sort((a, b) => Number(a.model === "") - Number(b.model === "") || b.total - a.total || a.model.localeCompare(b.model) || a.preset.localeCompare(b.preset));
    return { rows: out, docs, items: out.reduce((n, r) => n + r.total, 0), root: this.root };
  }
  async decide(id, roundNo, itemIds, decision) {
    await this.ensure();
    return this.exclusive(async () => {
      const meta = await this.readMeta(id);
      if (isFrozen(meta)) throw new DeskError("frozen", `不能处理修改。${FROZEN_WAY_ON}`);
      if (decision === "accept" && meta.stage === "verify") throw new DeskError("stage_forbidden", "核实阶段不改稿");
      const round2 = (await this.rounds(id)).find((r) => r.round === roundNo);
      if (!round2) throw new DeskError("not_found", `第 ${roundNo} 轮修改不存在`);
      let body = await this.readBody(id);
      const touched = [];
      const at = nowIso();
      const base = decision === "accept" ? await this.baseBody(id, round2, body) : null;
      const accepted = _DraftRepo.acceptedOf(round2);
      for (const itemId of itemIds) {
        const item = round2.items.find((i) => i.id === itemId);
        if (!item) throw new DeskError("not_found", `条目 ${itemId} 不存在`);
        if (item.status === "blocked" && decision === "reject" && !item.decided_at) {
          item.decided_at = at;
          touched.push(item);
          continue;
        }
        if (item.status !== "pending") {
          touched.push(item);
          continue;
        }
        if (decision === "reject") {
          item.status = "rejected";
          item.decided_at = at;
          touched.push(item);
          continue;
        }
        const found = item.quote === "" ? { index: -1 } : locateInRound({ base, body, accepted, item });
        if (found.error) item.status = "stale";
        else {
          body = applyAt(body, item, found.index).body;
          item.status = "accepted";
          accepted.push(item);
        }
        item.decided_at = at;
        touched.push(item);
      }
      await this.writeRound(id, round2);
      const acceptedNow = touched.filter((i) => i.status === "accepted" && i.decided_at === at).map((i) => i.id);
      if (acceptedNow.length) {
        await writeAtomic(join(this.dirOf(id), "draft.md"), body);
        meta.body_hash = sha256(body);
        if (meta.stage === "new") meta.stage = "draft";
        await this.markStale(id, body);
      }
      await this.writeMeta(id, meta);
      const note = acceptedNow.length ? `接受修改：${meta.title} 第 ${roundNo} 轮 ${acceptedNow.join(",")}` : `${decision === "reject" ? "拒绝" : "处理"}修改：${meta.title} 第 ${roundNo} 轮 ${itemIds.join(",")}`;
      const commit = await this.commit([this.relOf(id)], note);
      return { body, body_hash: sha256(body), commit, items: touched };
    });
  }
  async search(query, limit = 10) {
    await this.ensure();
    const q = String(query);
    const hits = [];
    const docs = join(this.root, "docs");
    for (const y of await safeDir(docs)) for (const m of await safeDir(join(docs, y))) for (const id of await safeDir(join(docs, y, m))) {
      if (!ID_RE.test(id) || hits.length >= limit) continue;
      let body;
      try {
        body = await readFile(join(docs, y, m, id, "draft.md"), "utf8");
      } catch {
        continue;
      }
      let i = body.indexOf(q);
      let title = id;
      try {
        title = str((await this.readMeta(id)).title) || id;
      } catch {
      }
      while (i !== -1 && hits.length < limit) {
        hits.push({ doc_id: id, title, snippet: body.slice(Math.max(0, i - 40), i + q.length + 40).replace(/\n+/g, " ") });
        i = body.indexOf(q, i + q.length);
      }
    }
    return hits;
  }
};
function normalizeBy(by) {
  if (!by || typeof by !== "object" || Array.isArray(by)) return null;
  const out = { role: str(by.role).slice(0, 40), agent: str(by.agent).slice(0, 40), provider: str(by.provider).slice(0, 200), model: str(by.model).slice(0, 200) };
  return out.model || out.provider || out.role ? out : null;
}
var BLOCKED_BY = ["number_changed", "name_changed"];
var ITEM_VIA = ["rewrite", "no_tools"];
var REWRITE_STALE_MSG = "选段之后正文改过，按段号和原文都对不上这段了";
function rewriteRefusal(meta, permission = "propose", roleLabel = "") {
  if (isFrozen(meta)) return { error: "stage_forbidden", stage: str(meta.stage), message: `${REFUSAL_MARK.frozen}本稿已定稿，正文锁定，不能换模型重写。${FROZEN_WAY_ON}。` };
  if (!PROPOSE_STAGES.includes(meta.stage)) return { error: "stage_forbidden", stage: str(meta.stage), message: `${REFUSAL_MARK.verify}核实阶段只出问题清单、不改稿，不能换模型重写。要改稿，请把阶段切回「起草」或「润色」。` };
  if (permission !== "propose") return { error: "role_forbidden", stage: str(meta.stage), message: `${REFUSAL_MARK.role}当前角色${roleLabel ? `「${roleLabel}」` : ""}在模型分工里是只读，不能换模型重写。要改稿，请在设置页「模型分工」把它的权限改成「可提修改」。` };
  return null;
}
async function usageSignature(dir) {
  const parts = [];
  const s2 = await stat(join(dir, "meta.yaml"));
  parts.push(`meta:${s2.ino}:${s2.size}:${s2.mtimeMs}`);
  for (const name of (await safeDir(join(dir, "changes"))).filter((n) => /^\d{3,}\.yaml$/.test(n)).sort()) {
    const f = await stat(join(dir, "changes", name));
    parts.push(`${name}:${f.ino}:${f.size}:${f.mtimeMs}`);
  }
  return parts.join("|");
}
function usageCounts(rounds, preset) {
  const out = /* @__PURE__ */ new Map();
  for (const r of rounds) for (const i of r.items) {
    const by = normalizeBy(i.by);
    const provider = by?.model ? by.provider : "";
    const model = by?.model || "";
    const key = `${provider}${model}${preset}`;
    const c = out.get(key) || { provider, model, preset, total: 0, accepted: 0, rejected: 0, pending: 0, stale: 0, rewrite: 0 };
    c.total++;
    if (i.status === "accepted") c.accepted++;
    else if (i.status === "rejected") c.rejected++;
    else if (i.status === "pending") c.pending++;
    else c.stale++;
    if (i.via === "rewrite") c.rewrite++;
    out.set(key, c);
  }
  return out;
}
function normalizeRound(r) {
  return {
    round: Number(r?.round) || 1,
    stage: str(r?.stage),
    by: str(r?.by),
    base_hash: str(r?.base_hash),
    created_at: str(r?.created_at),
    items: (Array.isArray(r?.items) ? r.items : []).map((i) => {
      const by = normalizeBy(i.by);
      return {
        id: str(i.id),
        para: Number.isInteger(i.para) && i.para >= 0 ? i.para : 0,
        quote: str(i.quote),
        after: str(i.after),
        reason: str(i.reason),
        basis: str(i.basis),
        status: ["pending", "accepted", "rejected", "blocked", "stale"].includes(i.status) ? i.status : "pending",
        decided_at: str(i.decided_at),
        ...by ? { by } : {},
        ...ITEM_VIA.includes(i.via) ? { via: i.via } : {},
        ...i.status === "blocked" && BLOCKED_BY.includes(i.blocked_by) ? { blocked_by: i.blocked_by, block_reason: str(i.block_reason).slice(0, 500) } : {}
      };
    })
  };
}
async function safeDir(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory() || d.isFile()).map((d) => d.name).filter((n) => !n.startsWith("."));
  } catch {
    return [];
  }
}

// src/server/roles.mjs
var import_yaml2 = __toESM(require_dist(), 1);
import { readFile as readFile2, mkdir as mkdir2, writeFile as writeFile2, rename as rename2 } from "node:fs/promises";
import { existsSync as existsSync2 } from "node:fs";
import { join as join2 } from "node:path";
var ROLES_FILE = "roles.yaml";
var ROLES_DIR = "roles";
var ROLE_IDS = ["draft", "verify", "polish", "convert", "extract", "outline", "utility"];
var ROLE_LABEL = { draft: "起草", verify: "核实", polish: "润色", convert: "格式转换", extract: "提取预设", outline: "PPT 逐页稿", utility: "标题摘要" };
var SESSION_ROLES = ["draft", "verify", "polish"];
var CHANNELS = ["session", "oneshot"];
var PERMISSIONS = ["read", "propose", "none"];
var ROLE_AGENTS = ["hermes", "dsh"];
var RETIRED_AGENTS = ["ekko", "ekko-agent"];
var retiredAgentText = (label2, raw, layer = "global") => `「${label2}」的 Agent 写的是 ${String(raw).slice(0, 40)}：内置 Ekko 已从写作台卸载，本次按 Hermes 运行；${layerLabel(layer)}没有改动${layer === "global" ? "，到设置页「模型分工」保存一次即写成 hermes" : "，改成 hermes 或删掉这项即可"}`;
var ROLE_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "enabled", "off"];
var LAYERS = ["builtin", "global", "preset", "doc", "oneshot"];
var ROLE_NOTE = {
  draft: "你是公文起草者，按文体骨架写正文；所有改动通过「修改」提交，由用户逐条决定。",
  verify: "你是核实者，只列出问题清单与出处，不改稿。",
  polish: "你是润色者，在不改变事实、数字、人名的前提下改进语言；所有改动通过「修改」提交。",
  convert: "你负责格式转换：把旧文档清洗成规范 Markdown，表格与正文、提纲与正文互转。",
  extract: "你负责从范文中提取文体预设：骨架、硬规则候选、标题句式，并注明依据出自哪篇哪段。",
  outline: "你负责把正文转成 PPT 逐页稿：每页标题与要点。",
  utility: "你负责标题、摘要与归档属性这类短输出。"
};
var emptyModel = () => ({ provider: "", model: "", reasoning_effort: "" });
var emptyFallback = () => ({ provider: "", model: "" });
function builtinRole(id) {
  const session = SESSION_ROLES.includes(id);
  return {
    agent: "hermes",
    model: emptyModel(),
    channel: session ? "session" : "oneshot",
    permission: id === "verify" ? "read" : session ? "propose" : "none",
    fallback: emptyFallback(),
    instructions: `${ROLES_DIR}/${id}.md`
  };
}
var builtinRoles = () => Object.fromEntries(ROLE_IDS.map((id) => [id, builtinRole(id)]));
function roleForStage(stage) {
  return stage === "verify" ? "verify" : stage === "polish" ? "polish" : "draft";
}
var str2 = (v) => typeof v === "string" ? v.trim() : "";
var isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function checkRole(id, raw, layer = "global") {
  const problems = [];
  const value = {};
  if (raw === void 0 || raw === null) return { value, problems };
  const label2 = ROLE_LABEL[id] || id;
  if (!isObj(raw)) return { value, problems: [`「${label2}」的配置应是一组键值，已忽略`] };
  const restricted = layer === "doc" || layer === "oneshot";
  if (restricted) {
    for (const key of ["channel", "permission", "instructions"]) if (raw[key] !== void 0) problems.push(`「${label2}」的 ${key} 只能在全局 roles.yaml 里改，${layerLabel(layer)}的这项设置已忽略`);
  }
  if (raw.agent !== void 0) {
    const a = str2(raw.agent);
    if (ROLE_AGENTS.includes(a)) value.agent = a;
    else if (RETIRED_AGENTS.includes(a)) {
      value.agent = "hermes";
      problems.push(retiredAgentText(label2, raw.agent, layer));
    } else problems.push(`「${label2}」的 Agent「${String(raw.agent).slice(0, 40)}」不认识，可选 ${ROLE_AGENTS.join("/")}`);
  }
  if (raw.model !== void 0) {
    if (!isObj(raw.model)) problems.push(`「${label2}」的 model 应写成 {provider, model, reasoning_effort}`);
    else {
      const provider = str2(raw.model.provider);
      const model = str2(raw.model.model);
      if (Boolean(provider) !== Boolean(model)) problems.push(`「${label2}」的模型要同时填提供商和模型名（现在只填了${provider ? "提供商" : "模型名"}）`);
      else if (provider || "provider" in raw.model && "model" in raw.model) {
        value.model = { provider, model };
      }
      if (raw.model.reasoning_effort !== void 0 && raw.model.reasoning_effort !== null) {
        const e = str2(raw.model.reasoning_effort);
        if (e && !ROLE_EFFORTS.includes(e)) problems.push(`「${label2}」的思考强度「${e}」不认识，可选 ${ROLE_EFFORTS.join("/")} 或留空（默认）`);
        else value.effort = e;
      } else if (value.model) value.effort = "";
    }
  }
  if (raw.fallback !== void 0 && raw.fallback !== null) {
    if (!isObj(raw.fallback)) problems.push(`「${label2}」的 fallback 应写成 {provider, model}`);
    else {
      const provider = str2(raw.fallback.provider);
      const model = str2(raw.fallback.model);
      if (Boolean(provider) !== Boolean(model)) problems.push(`「${label2}」的备用模型要同时填提供商和模型名`);
      else value.fallback = { provider, model };
    }
  }
  if (!restricted) {
    if (raw.channel !== void 0) {
      const c = str2(raw.channel);
      if (!CHANNELS.includes(c)) problems.push(`「${label2}」的通道「${String(raw.channel).slice(0, 20)}」不认识，只能是 session（会话）或 oneshot（一次性）`);
      else if (SESSION_ROLES.includes(id) && c !== "session") problems.push(`「${label2}」在对话里进行、要调用写作台工具，只能走会话通道（一次性调用没有工具和上下文）`);
      else value.channel = c;
    }
    if (raw.permission !== void 0) {
      const p = str2(raw.permission);
      if (!PERMISSIONS.includes(p)) problems.push(`「${label2}」的权限「${String(raw.permission).slice(0, 20)}」不认识，只能是 read（只读）、propose（可提修改）或 none（无工具）`);
      else if (id === "verify" && p !== "read") problems.push("「核实」只出问题清单、不改稿，权限只能是 read（只读）");
      else if (SESSION_ROLES.includes(id) && p === "none") problems.push(`「${label2}」在对话里要读稿，权限不能是 none`);
      else if (!SESSION_ROLES.includes(id) && ROLE_IDS.includes(id) && p !== "none" && (value.channel || builtinRole(id).channel) === "oneshot") problems.push(`「${label2}」走一次性调用，没有工具，权限只能是 none`);
      else value.permission = p;
    }
  }
  if (!restricted && raw.instructions !== void 0) {
    const p = str2(raw.instructions);
    if (!/^roles\/[^/\\]+\.md$/.test(p) || p.includes("..")) problems.push(`「${label2}」的指令文件要写成 roles/<文件名>.md，现在是「${String(raw.instructions).slice(0, 60)}」`);
    else value.instructions = p;
  }
  if (value.model && value.fallback && value.fallback.provider && value.fallback.provider === value.model.provider && value.fallback.model === value.model.model) {
    problems.push(`「${label2}」的备用模型和主模型相同，起不到回退作用`);
    delete value.fallback;
  }
  return { value, problems };
}
function parseRolesYaml(text2) {
  const problems = [];
  let doc = {};
  try {
    doc = import_yaml2.default.parse(String(text2 ?? "")) || {};
  } catch (error) {
    problems.push(`roles.yaml 不是合法的 YAML（${String(error.message).split("\n")[0].slice(0, 120)}），已按内置默认运行`);
    doc = {};
  }
  if (!isObj(doc)) doc = {};
  if (doc.roles !== void 0 && !isObj(doc.roles)) problems.push("roles.yaml 的 roles 应是按角色 ID 的键值表，已按内置默认运行");
  const roles = isObj(doc.roles) ? doc.roles : {};
  for (const id of ROLE_IDS) problems.push(...checkRole(id, roles[id], "global").problems);
  return { roles, problems };
}
var fieldsOf = (v) => {
  const out = [];
  if (v.agent !== void 0) out.push(["agent", v.agent]);
  if (v.model !== void 0) out.push(["model", v.model]);
  if (v.effort !== void 0) out.push(["effort", v.effort]);
  if (v.channel !== void 0) out.push(["channel", v.channel]);
  if (v.permission !== void 0) out.push(["permission", v.permission]);
  if (v.fallback !== void 0) out.push(["fallback", v.fallback]);
  if (v.instructions !== void 0) out.push(["instructions", v.instructions]);
  return out;
};
function resolveRole(id, { rolesFile = {}, presetRoles = {}, docOverrides = {}, oneShot = null } = {}) {
  const base = builtinRole(id);
  const cur = { agent: base.agent, model: { provider: "", model: "" }, effort: "", channel: base.channel, permission: base.permission, fallback: base.fallback, instructions: base.instructions };
  const sources = { agent: "builtin", model: "builtin", effort: "builtin", channel: "builtin", permission: "builtin", fallback: "builtin", instructions: "builtin" };
  const problems = [];
  const layers = [["global", rolesFile?.[id]], ["preset", presetRoles?.[id]], ["doc", docOverrides?.[id]], ["oneshot", oneShot]];
  for (const [layer, raw] of layers) {
    if (raw === void 0 || raw === null) continue;
    const checked = checkRole(id, raw, layer);
    problems.push(...checked.problems.map((p) => `${layerLabel(layer)}：${p}`));
    for (const [k, v] of fieldsOf(checked.value)) {
      if ((k === "model" || k === "fallback") && !v.provider && layer !== "global") continue;
      cur[k] = v;
      sources[k] = layer;
    }
  }
  const source = Object.values(sources).reduce((a, b) => LAYERS.indexOf(b) > LAYERS.indexOf(a) ? b : a, "builtin");
  return {
    role: id,
    label: ROLE_LABEL[id] || id,
    agent: cur.agent,
    model: { provider: cur.model.provider, model: cur.model.model, reasoning_effort: cur.effort },
    channel: cur.channel,
    permission: cur.permission,
    fallback: { provider: cur.fallback.provider, model: cur.fallback.model },
    instructions: cur.instructions,
    source,
    sources,
    problems
  };
}
var layerLabel = (layer) => ({ builtin: "内置默认", global: "全局 roles.yaml", preset: "文体预设", doc: "本稿", oneshot: "仅本次" })[layer] || layer;
function rolesTable(parsed) {
  return ROLE_IDS.map((id) => {
    const r = resolveRole(id, { rolesFile: parsed.roles });
    return { id, label: r.label, agent: r.agent, model: r.model, channel: r.channel, permission: r.permission, fallback: r.fallback, instructions: r.instructions };
  });
}
var DEFAULT_HEADER = [
  "# 公文写作台 · 角色与模型分工（设计文档 §5）",
  "# 由插件设置页「模型分工」维护，也可以手改；保存时只改下面七个角色的已知字段，其他键原样保留。",
  "# agent：hermes | dsh；model 留空＝跟随对话栏所选模型；",
  "# channel：session 会话 | oneshot 一次性；permission：read 只读 | propose 可提修改 | none 无工具；",
  "# fallback：主模型报错或空回复时改用的备用模型（同一 Agent），留空＝不回退。",
  ""
].join("\n");
function defaultRolesYaml() {
  return DEFAULT_HEADER + import_yaml2.default.stringify({ roles: builtinRoles() });
}
async function writeAtomic2(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile2(tmp, content, "utf8");
  await rename2(tmp, file);
}
async function loadRoles(repo) {
  await repo.ensure();
  const file = join2(repo.root, ROLES_FILE);
  let created = false;
  let commit = "";
  if (!existsSync2(file)) {
    commit = await repo.exclusive(async () => {
      if (existsSync2(file)) return "";
      await mkdir2(join2(repo.root, ROLES_DIR), { recursive: true });
      for (const id of ROLE_IDS) {
        const md = join2(repo.root, ROLES_DIR, `${id}.md`);
        if (!existsSync2(md)) await writeAtomic2(md, `# ${ROLE_LABEL[id]}（${id}）

${ROLE_NOTE[id]}
`);
      }
      await writeAtomic2(file, defaultRolesYaml());
      created = true;
      return repo.commit([ROLES_FILE, ROLES_DIR], "初始化角色配置");
    });
  }
  const text2 = await readFile2(file, "utf8");
  const parsed = parseRolesYaml(text2);
  return { ...parsed, text: text2, created, commit };
}
async function saveRoles(repo, rows, { DeskError: DeskError2 }) {
  const problems = [];
  const byId = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (!ROLE_IDS.includes(row?.id)) {
      problems.push(`不认识的角色「${String(row?.id).slice(0, 40)}」`);
      continue;
    }
    if (byId.has(row.id)) {
      problems.push(`角色「${ROLE_LABEL[row.id]}」重复`);
      continue;
    }
    const raw = { agent: row.agent, model: row.model, channel: row.channel, permission: row.permission, fallback: row.fallback, instructions: row.instructions };
    const { problems: p } = checkRole(row.id, raw, "global");
    problems.push(...p);
    byId.set(row.id, row);
  }
  if (problems.length) throw new DeskError2("invalid_input", `角色配置没有保存：${problems.join("；")}`);
  await loadRoles(repo);
  return repo.exclusive(async () => {
    const file = join2(repo.root, ROLES_FILE);
    const text2 = await readFile2(file, "utf8");
    let doc;
    try {
      doc = import_yaml2.default.parseDocument(text2);
    } catch {
      doc = null;
    }
    if (!doc || doc.errors?.length || doc.contents !== null && !import_yaml2.default.isMap(doc.contents)) doc = import_yaml2.default.parseDocument(defaultRolesYaml());
    if (!import_yaml2.default.isMap(doc.get("roles"))) doc.set("roles", doc.createNode({}));
    for (const [id, row] of byId) {
      const set = (path, value) => doc.setIn(["roles", id, ...path], value);
      if (!import_yaml2.default.isMap(doc.getIn(["roles", id]))) doc.setIn(["roles", id], doc.createNode({}));
      set(["agent"], str2(row.agent));
      if (!import_yaml2.default.isMap(doc.getIn(["roles", id, "model"]))) set(["model"], doc.createNode({}));
      set(["model", "provider"], str2(row.model?.provider));
      set(["model", "model"], str2(row.model?.model));
      set(["model", "reasoning_effort"], str2(row.model?.reasoning_effort));
      set(["channel"], str2(row.channel));
      set(["permission"], str2(row.permission));
      if (!import_yaml2.default.isMap(doc.getIn(["roles", id, "fallback"]))) set(["fallback"], doc.createNode({}));
      set(["fallback", "provider"], str2(row.fallback?.provider));
      set(["fallback", "model"], str2(row.fallback?.model));
      set(["instructions"], str2(row.instructions) || `${ROLES_DIR}/${id}.md`);
    }
    const out = doc.toString();
    await writeAtomic2(file, out);
    const commit = await repo.commit([ROLES_FILE], "更新角色配置");
    return { commit, ...parseRolesYaml(out) };
  });
}
function docRoleOverrides(meta) {
  const o = meta?.overrides;
  return isObj(o) && isObj(o.roles) ? o.roles : {};
}

// src/server/export.mjs
var import_yaml3 = __toESM(require_dist(), 1);
import { execFile as execFile2 } from "node:child_process";
import { existsSync as existsSync3, statSync, readdirSync, realpathSync } from "node:fs";
import { readFile as readFile3, stat as stat2, mkdir as mkdir3 } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { dirname, join as join3, delimiter, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
var PYTHON_ENV = "GONGWEN_PYTHON";
var PYTHON_CACHE_MS = 5 * 60 * 1e3;
var PYTHON_PROBE_MS = 15e3;
var DOWNLOAD_MAX_BYTES = 13e5;
var NOTES_NAME = "写作说明.md";
var CHECK_NAME = "校验.json";
var DOCX_NAME_RE = /^[^/\\\0]{1,60}\.docx$/;
function findPluginRoot(start = import.meta.url) {
  let dir = dirname(fileURLToPath(start));
  for (let i = 0; i < 5; i++) {
    if (existsSync3(join3(dir, "layout.yaml")) && existsSync3(join3(dir, "scripts", "export", "md2docx.py"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return "";
}
var docxNameOf = (title) => `${slugify(title || "未命名稿")}.docx`;
function pyEnv() {
  return {
    ...process.env,
    HOME: process.env.HOME || homedir2(),
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
    PYTHONDONTWRITEBYTECODE: "1"
  };
}
function runPy(python, script, args, { signal, timeout = 12e4 } = {}) {
  return new Promise((resolve2) => {
    execFile2(python, [script, ...args], { timeout, maxBuffer: 16 * 1024 * 1024, signal, env: pyEnv() }, (error, stdout, stderr) => {
      resolve2({ code: error ? typeof error.code === "number" ? error.code : -1 : 0, stdout: String(stdout || ""), stderr: String(stderr || ""), error });
    });
  });
}
function findCommand(cmd, { searchPath, platform = process.platform } = {}) {
  if (isAbsolute(cmd)) {
    try {
      return statSync(cmd).isFile() ? cmd : "";
    } catch {
      return "";
    }
  }
  const path = searchPath ?? process.env.PATH ?? "";
  const exts = platform === "win32" ? ["", ...(process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").filter(Boolean).map((e) => e.toLowerCase())] : [""];
  for (const dir of String(path).split(platform === "win32" ? ";" : delimiter).filter(Boolean)) {
    for (const e of exts) {
      const p = join3(dir, cmd + e);
      try {
        if (statSync(p).isFile()) return p;
      } catch {
      }
    }
  }
  return "";
}
function pythonCandidates({ explicit = "", dataDir = "", env = process.env, platform = process.platform, searchPath, common = true } = {}) {
  const win = platform === "win32";
  const list = [];
  if (explicit) list.push({ path: String(explicit), source: "插件配置" });
  if (env[PYTHON_ENV]) list.push({ path: String(env[PYTHON_ENV]), source: `环境变量 ${PYTHON_ENV}` });
  if (dataDir) list.push({ path: win ? join3(dataDir, "venv", "Scripts", "python.exe") : join3(dataDir, "venv", "bin", "python3"), source: "插件数据目录 venv" });
  for (const name of win ? ["python", "python3"] : ["python3", "python"]) list.push({ path: findCommand(name, { searchPath, platform }), source: `PATH ${name}`, name });
  if (!common) {
  } else if (win) {
    const base = join3(env.LOCALAPPDATA || "", "Programs", "Python");
    let dirs = [];
    try {
      dirs = readdirSync(base).filter((d) => /^Python3\d+/i.test(d)).sort().reverse();
    } catch {
    }
    for (const d of dirs) list.push({ path: join3(base, d, "python.exe"), source: "Windows 安装目录" });
  } else {
    for (const [p, source] of [["/usr/bin/python3", "系统 Python"], ["/opt/homebrew/bin/python3", "Homebrew"], ["/usr/local/bin/python3", "/usr/local"]]) list.push({ path: p, source });
  }
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const c of list) {
    const exists = c.path && (() => {
      try {
        return statSync(c.path).isFile();
      } catch {
        return false;
      }
    })();
    let key = c.path;
    if (exists) {
      try {
        key = realpathSync(c.path);
      } catch {
      }
    }
    if (!exists && !["插件配置", `环境变量 ${PYTHON_ENV}`, "插件数据目录 venv"].includes(c.source) && !c.name) continue;
    if (exists && seen.has(key)) continue;
    if (exists) seen.add(key);
    out.push({ path: exists ? c.path : "", want: c.path || c.name || "", source: c.source });
  }
  return out;
}
var PROBE_PY = `import sys, json
r = {"python": "%d.%d.%d" % tuple(sys.version_info[:3]), "missing": []}
if sys.version_info < (3, 9):
    r["missing"].append("Python 3.9+")
try:
    import docx
    try:
        import importlib.metadata as m
        r["docx"] = m.version("python-docx")
    except Exception:
        r["docx"] = getattr(docx, "__version__", "?")
except Exception:
    r["missing"].append("python-docx")
try:
    import yaml
    r["yaml"] = getattr(yaml, "__version__", "?")
except Exception:
    r["missing"].append("PyYAML")
try:
    import importlib.util as u
    r["pdf"] = next((n for n in ("fitz", "pdfplumber", "pypdf") if u.find_spec(n)), "")
except Exception:
    r["pdf"] = ""
print(json.dumps(r))
`;
function probePython(path, { signal, timeout = PYTHON_PROBE_MS } = {}) {
  return new Promise((resolve2) => {
    if (!path) return resolve2({ ok: false, path: "", missing: [], error: "没有这个解释器" });
    execFile2(path, ["-c", PROBE_PY], { timeout, maxBuffer: 1024 * 1024, signal, env: pyEnv() }, (error, stdout, stderr) => {
      if (error) {
        const why2 = error.name === "AbortError" ? "已中止" : error.code === "ENOENT" ? "没有这个解释器" : error.killed ? "探测超时" : String(stderr || error.message).trim().split("\n").pop().slice(0, 200);
        return resolve2({ ok: false, path, missing: [], error: why2, aborted: error.name === "AbortError" });
      }
      try {
        const r = JSON.parse(String(stdout).trim().split("\n").pop());
        resolve2({ ok: !r.missing.length, path, version: r.python, docx: r.docx || "", yaml: r.yaml || "", pdf: r.pdf || "", missing: r.missing });
      } catch {
        resolve2({ ok: false, path, missing: [], error: "探测输出看不懂（不是 Python？）" });
      }
    });
  });
}
var pythonCache = /* @__PURE__ */ new Map();
var resetPythonCache = () => pythonCache.clear();
async function detectExportPython({ explicit = "", dataDir = "", signal, fresh = false, env = process.env, platform = process.platform, searchPath, common = true, now = Date.now() } = {}) {
  if (explicit) return { ok: true, path: String(explicit), source: "插件配置", version: "", docx: "", yaml: "", tried: [] };
  const cands = pythonCandidates({ dataDir, env, platform, searchPath, common });
  const key = JSON.stringify(cands);
  const hit = pythonCache.get(key);
  if (!fresh && hit && now - hit.at < PYTHON_CACHE_MS) return hit.result;
  const tried = [];
  for (const c of cands) {
    if (signal?.aborted) break;
    const r = c.path ? await probePython(c.path, { signal }) : { ok: false, missing: [], error: "没有这个解释器" };
    tried.push({ path: c.path, want: c.want, source: c.source, ok: r.ok, missing: r.missing || [], error: r.error || "", version: r.version || "", pdf: r.pdf || "" });
    if (r.ok) {
      const result = { ok: true, path: c.path, source: c.source, version: r.version, docx: r.docx, yaml: r.yaml, pdf: r.pdf || "", tried };
      pythonCache.set(key, { at: now, result });
      return result;
    }
  }
  return { ok: false, path: "", source: "", version: "", docx: "", yaml: "", tried };
}
var triedText = (t) => `${t.path || (/^PATH /.test(t.source) ? t.source : t.want || t.source)}${t.ok ? "（可用）" : t.missing?.length ? `（缺 ${t.missing.join("、")}）` : `（${t.error || "不可用"}）`}`;
function pythonInstallHint({ platform = process.platform, dataDir = "", hasPython = true } = {}) {
  const win = platform === "win32";
  const py = win ? "py" : "python3";
  const lines = [];
  if (!hasPython) {
    lines.push(win ? "先装 Python 3.9 或以上：到 python.org 下载 Windows 安装包，安装时勾选「Add python.exe to PATH」。" : platform === "darwin" ? "先装 Python 3.9 或以上：终端运行 xcode-select --install（系统自带 python3），或 brew install python。" : "先装 Python 3.9 或以上：sudo apt install python3 python3-pip python3-venv（Fedora 用 dnf）。");
  }
  lines.push("安装出件依赖（任选一种）：");
  lines.push(`① ${py} -m pip install --user python-docx pyyaml`);
  lines.push("② 用 uv：uv pip install --system python-docx pyyaml");
  if (dataDir) {
    const venv = join3(dataDir, "venv");
    const vpy = win ? join3(venv, "Scripts", "python.exe") : join3(venv, "bin", "python3");
    lines.push(`③ 专用环境（不动系统 Python，写作台自动识别）：${py} -m venv "${venv}" && "${vpy}" -m pip install python-docx pyyaml`);
  }
  lines.push(`装在别的位置时，把环境变量 ${PYTHON_ENV} 设成那个解释器的路径，再重启 Studio。`);
  return lines.join("\n");
}
function noPythonError(found, opts = {}) {
  const tried = found.tried.map(triedText).join("、") || "（一个候选都没有）";
  const hasPython = found.tried.some((t) => t.path && !/没有这个解释器/.test(t.error || ""));
  const py = (opts.platform || process.platform) === "win32" ? "py" : "python3";
  const quick = hasPython ? `装法：终端运行 ${py} -m pip install --user python-docx pyyaml，或到设置页「运行环境」复制安装命令` : "本机还没有 Python 3.9+，先装 Python，再按设置页「运行环境」的指引装依赖";
  return new DeskError("export_failed", `没有找到可用于导出 Word 的 Python（需要 3.9 及以上，并装有 python-docx 与 PyYAML）。${quick}。已检查：${tried}。
${pythonInstallHint({ ...opts, hasPython })}`.slice(0, 1900));
}
var humanErr = (r, fallback, python = "") => {
  if (r.error && r.error.name === "AbortError") return "出件已中止";
  if (r.error && r.error.code === "ENOENT") return `找不到 Python 解释器 ${python}`;
  if (r.error && r.error.killed) return `${fallback}：脚本超时`;
  const lines = r.stderr.split("\n").map((s2) => s2.trim().replace(/^(出件失败|写作说明生成失败|校验无法进行)：/, "")).filter(Boolean);
  const real = lines.filter((l) => !l.startsWith("【"));
  const main = real.filter((l) => /失败|无法|不允许|不在|不存在|错误|为空/.test(l));
  return (main.length ? main : real.slice(-3)).join("；").slice(0, 600) || `${fallback}（退出码 ${r.code}）`;
};
async function layoutPresets(layoutPath) {
  try {
    const data = import_yaml3.default.parse(await readFile3(layoutPath, "utf8")) || {};
    return data.overrides && typeof data.overrides === "object" ? Object.keys(data.overrides) : [];
  } catch {
    return [];
  }
}
function verifySummary(res) {
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  const by = (k) => rows.filter((r) => r.result === k);
  const pick = (list) => list.slice(0, 20).map((r) => ({ item: String(r.item).slice(0, 200), expect: String(r.expect).slice(0, 300), actual: String(r.actual).slice(0, 300) }));
  const out = { ok: Boolean(res?.ok), total: rows.length, pass: by("PASS").length, warn: by("WARN").length, fail: by("FAIL").length, failed_items: pick(by("FAIL")), warn_items: pick(by("WARN")) };
  if (res?.chars && Number.isInteger(res.chars.md) && Number.isInteger(res.chars.docx)) out.chars = { md: res.chars.md, docx: res.chars.docx };
  return out;
}
async function exportPython({ python, dataDir, signal, pythonProbe = {} }) {
  const found = await detectExportPython({ ...pythonProbe, explicit: python, dataDir, signal });
  if (signal?.aborted) throw new DeskError("export_failed", "出件已中止");
  if (!found.ok) throw noPythonError(found, { dataDir });
  return found.path;
}
var pyBroken = (r) => r.error && r.error.code === "ENOENT" || /ModuleNotFoundError|No module named/.test(r.stderr);
async function exportDocx(repo, id, { preset, pluginRoot = findPluginRoot(), python = "", dataDir = "", pythonProbe = {}, signal } = {}) {
  if (!pluginRoot) throw new DeskError("internal_error", "找不到出件脚本（插件目录缺 layout.yaml 或 scripts/export）");
  await repo.ensure();
  python = await exportPython({ python, dataDir, signal, pythonProbe });
  const layout = join3(pluginRoot, "layout.yaml");
  const scripts = join3(pluginRoot, "scripts", "export");
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    const view = repo.view(meta, id);
    const dir = repo.dirOf(id);
    const body = await repo.readBody(id);
    if (!body.trim()) throw new DeskError("invalid_input", "稿件正文为空，没有可导出的内容");
    const presets = await layoutPresets(layout);
    if (preset && !presets.includes(preset)) throw new DeskError("invalid_input", `版式里没有文体「${preset}」，可用：${presets.join("、") || "（无）"}`);
    const usePreset = preset || (presets.includes(view.preset) ? view.preset : "");
    const presetArgs = usePreset ? ["--preset", usePreset] : [];
    const name = docxNameOf(view.title);
    const outDir = join3(dir, "out");
    await mkdir3(outDir, { recursive: true });
    const draft = join3(dir, "draft.md");
    const docx = join3(outDir, name);
    const made = await runPy(python, join3(scripts, "md2docx.py"), ["--in", draft, "--layout", layout, "--out", docx, "--doc-dir", dir, "--json", ...presetArgs], { signal });
    if (made.code !== 0) {
      if (pyBroken(made)) resetPythonCache();
      throw new DeskError("export_failed", humanErr(made, "排版失败", python));
    }
    let produced;
    try {
      produced = JSON.parse(made.stdout.trim().split("\n").pop());
    } catch {
      throw new DeskError("export_failed", "排版脚本没有返回结果");
    }
    const checked = await runPy(python, join3(scripts, "verify_docx.py"), ["--docx", docx, "--layout", layout, "--md", draft, "--json", "--out-json", join3(outDir, CHECK_NAME), ...presetArgs], { signal });
    if (checked.code !== 0 && checked.code !== 1) throw new DeskError("export_failed", humanErr(checked, "XML 校验无法进行", python));
    let verify;
    try {
      verify = verifySummary(JSON.parse(checked.stdout));
    } catch {
      throw new DeskError("export_failed", "XML 校验没有返回结果");
    }
    const noted = await runPy(python, join3(scripts, "notes.py"), ["--dir", dir, "--out", join3(outDir, NOTES_NAME), `--title=${view.title}`], { signal });
    if (noted.code !== 0) throw new DeskError("export_failed", humanErr(noted, "写作说明生成失败", python));
    const frozen = view.stage === "frozen" || view.stage === "archived";
    const rel = `${repo.relOf(id)}/out`;
    const commit = await repo.commit([rel], `出件：${view.title} → out/${name}${frozen ? "" : "（过程稿）"}`);
    const bytes = (await stat2(docx)).size;
    const warnings = made.stderr.split("\n").map((s2) => s2.trim()).filter((s2) => /^【/.test(s2)).slice(0, 20).map((s2) => s2.slice(0, 300));
    return {
      doc_id: id,
      name,
      file: `out/${name}`,
      path: docx,
      bytes,
      sha256: String(produced.sha256 || ""),
      notes: `out/${NOTES_NAME}`,
      check: `out/${CHECK_NAME}`,
      preset: usePreset,
      stage: view.stage,
      draft: !frozen,
      commit,
      downloadable: bytes <= DOWNLOAD_MAX_BYTES,
      verify,
      warnings
    };
  });
}
async function exportNotes(repo, id, { pluginRoot = findPluginRoot(), python = "", dataDir = "", pythonProbe = {}, signal } = {}) {
  if (!pluginRoot) throw new DeskError("internal_error", "找不到出件脚本（插件目录缺 scripts/export）");
  await repo.ensure();
  python = await exportPython({ python, dataDir, signal, pythonProbe });
  return repo.exclusive(async () => {
    const view = repo.view(await repo.readMeta(id), id);
    const dir = repo.dirOf(id);
    const out = join3(dir, "out", NOTES_NAME);
    await mkdir3(dirname(out), { recursive: true });
    const r = await runPy(python, join3(pluginRoot, "scripts", "export", "notes.py"), ["--dir", dir, "--out", out, `--title=${view.title}`], { signal, timeout: 3e4 });
    if (r.code !== 0) {
      if (pyBroken(r)) resetPythonCache();
      throw new DeskError("export_failed", humanErr(r, "写作说明生成失败", python));
    }
    const commit = await repo.commit([`${repo.relOf(id)}/out`], `写作说明：${view.title}`);
    const markdown = await readFile3(out, "utf8");
    return { path: `out/${NOTES_NAME}`, commit, markdown: markdown.slice(0, 2e5) };
  });
}
async function readExport(repo, id, name) {
  if (!DOCX_NAME_RE.test(String(name)) || String(name).includes("..")) throw new DeskError("invalid_input", `文件名不合法：${String(name).slice(0, 80)}`);
  await repo.readMeta(id);
  const file = join3(repo.dirOf(id), "out", name);
  let info;
  try {
    info = await stat2(file);
  } catch {
    throw new DeskError("not_found", `out/${name} 不存在，请先导出`);
  }
  if (!info.isFile()) throw new DeskError("not_found", `out/${name} 不是文件`);
  if (info.size > DOWNLOAD_MAX_BYTES) throw new DeskError("too_large", `out/${name} 有 ${info.size} 字节，超过浏览器下载上限 ${DOWNLOAD_MAX_BYTES} 字节；请直接到稿件目录取件：${file}`);
  const data = await readFile3(file);
  return { name, bytes: data.length, data_base64: data.toString("base64") };
}

// src/server/convert.mjs
import { execFile as execFile3 } from "node:child_process";
import { existsSync as existsSync4 } from "node:fs";
import { mkdtemp, writeFile as writeFile3, readFile as readFile4, rm as rm2, readdir as readdir2 } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join as join4 } from "node:path";
import { inflateRaw } from "node:zlib";
import { promisify } from "node:util";
var inflateRawAsync = promisify(inflateRaw);
var BUILTIN_EXTS = ["docx", "xlsx", "pptx", "odt", "rtf", "md", "markdown", "txt", "csv"];
var TEXT_EXTS = ["md", "markdown", "txt"];
var TOOL_CHAIN = {
  pdf: ["anydoc", "pdftotext", "python"],
  doc: ["anydoc", "textutil", "antiword", "catdoc", "soffice"]
};
var TOOL_TIMEOUT_MS = 1e5;
var ZIP_PART_MAX = 64 * 1024 * 1024;
var TABLE_ROWS_MAX = 2e3;
var TABLE_COLS_MAX = 60;
var extOf = (name) => (/\.([A-Za-z0-9]{1,8})$/.exec(String(name || ""))?.[1] || "").toLowerCase();
var abortError = () => {
  const e = new Error("转换已中止");
  e.name = "AbortError";
  return e;
};
var checkAbort = (signal) => {
  if (signal?.aborted) throw abortError();
};
function openZip(buffer, { signal } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 22 || buf.readUInt32LE(0) !== 67324752) throw new Error("不是有效的 zip 文档（文件头不对，可能已损坏或不是这个格式）");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65557); i--) {
    if (buf.readUInt32LE(i) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip 结构损坏（找不到目录区）");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = /* @__PURE__ */ new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 33639248) throw new Error("zip 结构损坏（目录项不完整）");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 2048 ? "utf8" : "latin1", p + 46, p + 46 + nlen);
    entries.set(name, { flags, method, csize, usize, local });
    p += 46 + nlen + xlen + clen;
  }
  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    async read(name) {
      checkAbort(signal);
      const e = entries.get(name);
      if (!e) throw new Error(`文档缺少部件 ${name}`);
      if (e.flags & 1) throw new Error("文档已加密，请先在 Word / WPS 里取消密码再导入");
      if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 67324752) throw new Error("zip 结构损坏（部件头不对）");
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const raw = buf.subarray(start, start + e.csize);
      if (raw.length < e.csize) throw new Error("zip 结构损坏（部件被截断）");
      if (e.usize > ZIP_PART_MAX) throw new Error(`文档部件 ${name} 过大`);
      let out;
      if (e.method === 0) out = Buffer.from(raw);
      else if (e.method === 8) {
        try {
          out = await inflateRawAsync(raw, { maxOutputLength: ZIP_PART_MAX });
        } catch (error) {
          throw new Error(`zip 解压失败（${String(error?.code || error?.message || error).slice(0, 80)}）`);
        }
      } else throw new Error(`不支持的 zip 压缩方式 ${e.method}`);
      checkAbort(signal);
      return out;
    }
  };
}
var ENTITY = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
var decodeEntities = (s2) => String(s2).replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_, e) => {
  if (e[0] !== "#") return ENTITY[e];
  const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
});
var TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
var ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
function parseXml(xml) {
  const root = { n: "#root", a: {}, c: [] };
  const stack = [root];
  TOKEN.lastIndex = 0;
  let m;
  while (m = TOKEN.exec(xml)) {
    const top = stack[stack.length - 1];
    if (m[6] !== void 0) {
      top.c.push(decodeEntities(m[6]));
      continue;
    }
    if (m[1] !== void 0) {
      top.c.push(m[1]);
      continue;
    }
    if (m[3] === void 0) continue;
    if (m[2] === "/") {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].n === m[3]) {
        stack.length = i;
        break;
      }
      continue;
    }
    const a = {};
    ATTR.lastIndex = 0;
    let am;
    while (am = ATTR.exec(m[4] || "")) a[am[1]] = decodeEntities(am[2] ?? am[3] ?? "");
    const el = { n: m[3], a, c: [] };
    top.c.push(el);
    if (m[5] !== "/") stack.push(el);
  }
  return root;
}
var kids = (el, name) => (el?.c || []).filter((x) => typeof x !== "string" && (!name || x.n === name));
var kid = (el, name) => (el?.c || []).find((x) => typeof x !== "string" && x.n === name);
function find(el, name, out = []) {
  for (const x of el?.c || []) if (typeof x !== "string") {
    if (x.n === name) out.push(x);
    else find(x, name, out);
  }
  return out;
}
var relsOf = (xml) => new Map(find(parseXml(xml), "Relationship").map((r) => [r.a.Id, r.a.Target]));
var joinPart = (base, target) => {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
};
var cellText = (s2) => String(s2).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim();
function markdownTable(rows) {
  let body = rows.map((r) => r.map((c) => cellText(c ?? ""))).filter((r) => r.some(Boolean));
  if (!body.length) return "";
  let cols = Math.min(TABLE_COLS_MAX, Math.max(...body.map((r) => r.length)));
  while (cols > 1 && body.every((r) => !r[cols - 1])) cols--;
  let more = 0;
  if (body.length > TABLE_ROWS_MAX + 1) {
    more = body.length - TABLE_ROWS_MAX - 1;
    body = body.slice(0, TABLE_ROWS_MAX + 1);
  }
  const line = (r) => `| ${Array.from({ length: cols }, (_, i) => r[i] || " ").join(" | ")} |`;
  const out = [line(body[0]), `| ${Array(cols).fill("---").join(" | ")} |`, ...body.slice(1).map(line)];
  if (more) out.push("", `（表格过长，以下省略 ${more} 行）`);
  return out.join("\n");
}
var joinBlocks = (blocks) => blocks.map((b) => b.replace(/[ \t]+$/gm, "")).filter((b) => b.trim()).join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
var CN_DIGIT = "〇一二三四五六七八九";
function chineseCount(n) {
  if (n <= 0) return String(n);
  if (n < 10) return CN_DIGIT[n];
  if (n < 20) return `十${n % 10 ? CN_DIGIT[n % 10] : ""}`;
  if (n < 100) return `${CN_DIGIT[Math.floor(n / 10)]}十${n % 10 ? CN_DIGIT[n % 10] : ""}`;
  if (n < 1e3) {
    const rest = n % 100;
    return `${CN_DIGIT[Math.floor(n / 100)]}百${rest === 0 ? "" : rest < 10 ? `零${CN_DIGIT[rest]}` : rest < 20 ? `一${chineseCount(rest)}` : chineseCount(rest)}`;
  }
  return String(n);
}
var roman = (n) => {
  if (n <= 0 || n >= 4e3) return String(n);
  const t = [[1e3, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let s2 = "";
  for (const [v, r] of t) while (n >= v) {
    s2 += r;
    n -= v;
  }
  return s2;
};
var letters = (n) => {
  let s2 = "";
  while (n > 0) {
    n--;
    s2 = String.fromCharCode(97 + n % 26) + s2;
    n = Math.floor(n / 26);
  }
  return s2;
};
function formatNumber(n, fmt) {
  switch (fmt) {
    case "chineseCounting":
    case "chineseCountingThousand":
    case "chineseLegalSimplified":
    case "ideographTraditional":
      return chineseCount(n);
    case "ideographDigital":
      return String(n).split("").map((d) => CN_DIGIT[d]).join("");
    case "decimalEnclosedCircle":
    case "decimalEnclosedCircleChinese":
      return n >= 1 && n <= 20 ? String.fromCodePoint(9312 + n - 1) : String(n);
    case "decimalFullWidth":
    case "decimalFullWidth2":
      return String(n).replace(/\d/g, (d) => String.fromCharCode(65296 + Number(d)));
    case "lowerLetter":
      return letters(n);
    case "upperLetter":
      return letters(n).toUpperCase();
    case "lowerRoman":
      return roman(n).toLowerCase();
    case "upperRoman":
      return roman(n);
    case "decimalZero":
      return n < 10 ? `0${n}` : String(n);
    default:
      return String(n);
  }
}
function readNumbering(xml) {
  const abstract = /* @__PURE__ */ new Map(), nums = /* @__PURE__ */ new Map();
  if (!xml) return { abstract, nums };
  const root = parseXml(xml);
  for (const an of find(root, "w:abstractNum")) {
    const lv = /* @__PURE__ */ new Map();
    for (const l of kids(an, "w:lvl")) {
      lv.set(Number(l.a["w:ilvl"] || 0), {
        start: Number(kid(l, "w:start")?.a["w:val"] ?? 1),
        fmt: kid(l, "w:numFmt")?.a["w:val"] || "decimal",
        text: kid(l, "w:lvlText")?.a["w:val"] ?? "",
        suff: kid(l, "w:suff")?.a["w:val"] || "tab"
      });
    }
    abstract.set(an.a["w:abstractNumId"], lv);
  }
  for (const n of find(root, "w:num")) {
    const starts = /* @__PURE__ */ new Map();
    for (const o of kids(n, "w:lvlOverride")) {
      const so = kid(o, "w:startOverride");
      if (so) starts.set(Number(o.a["w:ilvl"] || 0), Number(so.a["w:val"]));
    }
    nums.set(n.a["w:numId"], { abs: kid(n, "w:abstractNumId")?.a["w:val"], starts });
  }
  return { abstract, nums };
}
function readStyles(xml) {
  const styles = /* @__PURE__ */ new Map();
  if (!xml) return styles;
  for (const s2 of find(parseXml(xml), "w:style")) {
    const name = String(kid(s2, "w:name")?.a["w:val"] || "");
    const ppr = kid(s2, "w:pPr");
    const numPr = kid(ppr, "w:numPr");
    styles.set(s2.a["w:styleId"], {
      name,
      basedOn: kid(s2, "w:basedOn")?.a["w:val"] || "",
      numId: kid(numPr, "w:numId")?.a["w:val"],
      ilvl: kid(numPr, "w:ilvl")?.a["w:val"]
    });
  }
  return styles;
}
function headingLevel(styleId, styles) {
  for (let id = styleId, i = 0; id && i < 8; i++) {
    const s2 = styles.get(id);
    const name = (s2?.name || id).trim();
    let m = /^(?:heading|标题)\s*([1-6])$/i.exec(name);
    if (m) return Number(m[1]);
    if (/^(?:title|标题)$/i.test(name)) return 1;
    if (!s2) {
      m = /^Heading([1-6])$/.exec(id);
      return m ? Number(m[1]) : 0;
    }
    id = s2.basedOn;
  }
  return 0;
}
async function docxToMarkdown(zip) {
  if (!zip.has("word/document.xml")) throw new Error("不是 Word 文档（缺少 word/document.xml）");
  const [doc, stylesXml, numXml] = await Promise.all([
    zip.read("word/document.xml").then(String),
    zip.has("word/styles.xml") ? zip.read("word/styles.xml").then(String) : "",
    zip.has("word/numbering.xml") ? zip.read("word/numbering.xml").then(String) : ""
  ]);
  const styles = readStyles(stylesXml);
  const numbering = readNumbering(numXml);
  const counters = /* @__PURE__ */ new Map();
  const listLabel = (numId, ilvl) => {
    const n = numbering.nums.get(numId);
    const lv = n && numbering.abstract.get(n.abs);
    if (!lv || !lv.has(ilvl)) return "";
    const key = numId;
    const c = counters.get(key) || [];
    for (let i = 0; i < ilvl; i++) if (c[i] === void 0) c[i] = n.starts.get(i) ?? lv.get(i)?.start ?? 1;
    c[ilvl] = c[ilvl] === void 0 ? n.starts.get(ilvl) ?? lv.get(ilvl).start : c[ilvl] + 1;
    c.length = ilvl + 1;
    counters.set(key, c);
    const cur = lv.get(ilvl);
    if (cur.fmt === "bullet") return "- ";
    if (cur.fmt === "none") return "";
    const label2 = cur.text.replace(/%([1-9])/g, (_, k) => formatNumber(c[k - 1] ?? 1, lv.get(k - 1)?.fmt || "decimal"));
    return !label2 || cur.suff === "nothing" || /[、，．。）)\u3001]$/.test(label2) ? label2 : `${label2} `;
  };
  const runText = (el) => {
    let s2 = "";
    for (const x of el.c) {
      if (typeof x === "string") continue;
      switch (x.n) {
        case "w:t":
          s2 += x.c.filter((t) => typeof t === "string").join("");
          break;
        case "w:tab":
        case "w:ptab":
          s2 += " ";
          break;
        case "w:br":
        case "w:cr":
          if (x.a["w:type"] !== "page" && x.a["w:type"] !== "column") s2 += "\n";
          break;
        case "w:noBreakHyphen":
          s2 += "-";
          break;
        // 不取：删除的修订、域代码、脚注引用、图片、mc:Fallback（与 mc:Choice 内容重复）
        case "w:delText":
        case "w:instrText":
        case "w:del":
        case "w:footnoteReference":
        case "w:endnoteReference":
        case "w:drawing":
        case "w:pict":
        case "w:object":
        case "mc:Fallback":
        case "w:rPr":
        case "w:pPr":
          break;
        case "w:txbxContent":
          break;
        // 文本框里的段落由外层另起块处理
        default:
          s2 += runText(x);
      }
    }
    return s2;
  };
  const blocks = [];
  const usesTitle = find(parseXml(doc), "w:pStyle").some((ps) => {
    const n = (styles.get(ps.a["w:val"])?.name || ps.a["w:val"] || "").trim();
    return /^(?:title|标题)$/i.test(n);
  });
  const paragraph = (p) => {
    const ppr = kid(p, "w:pPr");
    const styleId = kid(ppr, "w:pStyle")?.a["w:val"] || "";
    const numPr = kid(ppr, "w:numPr");
    const st = styles.get(styleId);
    const numId = kid(numPr, "w:numId")?.a["w:val"] ?? st?.numId;
    const ilvl = Number(kid(numPr, "w:ilvl")?.a["w:val"] ?? st?.ilvl ?? 0);
    const text2 = runText(p).replace(/[ \u00a0]+\n/g, "\n").trim();
    const boxes = find(p, "w:txbxContent").filter((b) => !find(p, "mc:Fallback").some((f) => find(f, "w:txbxContent").includes(b)));
    if (text2) {
      const label2 = numId && numId !== "0" ? listLabel(numId, ilvl) : "";
      const raw = headingLevel(styleId, styles);
      const isTitle = raw === 1 && /^(?:title|标题)$/i.test((st?.name || styleId).trim());
      const level = raw && usesTitle && !isTitle ? Math.min(6, raw + 1) : raw;
      blocks.push(level ? `${"#".repeat(level)} ${label2}${text2.replace(/\n+/g, " ")}` : `${label2}${text2}`);
    }
    for (const b of boxes) walk(b);
  };
  const tableRows = (tbl) => kids(tbl, "w:tr").map((tr) => {
    const row = [];
    for (const tc of kids(tr, "w:tc")) {
      const pr = kid(tc, "w:tcPr");
      const span = Math.max(1, Number(kid(pr, "w:gridSpan")?.a["w:val"] || 1));
      const vm = kid(pr, "w:vMerge");
      const cont = vm && vm.a["w:val"] !== "restart";
      const t = cont ? "" : find(tc, "w:p").map((p) => runText(p).trim()).filter(Boolean).join(" ");
      row.push(t);
      for (let i = 1; i < span; i++) row.push("");
    }
    return row;
  });
  const walk = (el) => {
    for (const x of el.c) {
      if (typeof x === "string") continue;
      if (x.n === "w:p") paragraph(x);
      else if (x.n === "w:tbl") {
        const t = markdownTable(tableRows(x));
        if (t) blocks.push(t);
      } else if (x.n === "w:sectPr" || x.n === "mc:Fallback") continue;
      else walk(x);
    }
  };
  const body = find(parseXml(doc), "w:body")[0];
  if (!body) throw new Error("Word 文档没有正文（w:body）");
  walk(body);
  return joinBlocks(blocks);
}
var colIndex = (ref) => {
  const m = /^([A-Z]+)/.exec(String(ref || ""));
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
};
var textOf = (el, skip = /* @__PURE__ */ new Set()) => (el?.c || []).map((x) => typeof x === "string" ? x : skip.has(x.n) ? "" : textOf(x, skip)).join("");
async function xlsxToMarkdown(zip, signal) {
  if (!zip.has("xl/workbook.xml")) throw new Error("不是 Excel 文档（缺少 xl/workbook.xml）");
  const wb = parseXml(String(await zip.read("xl/workbook.xml")));
  const rels = zip.has("xl/_rels/workbook.xml.rels") ? relsOf(String(await zip.read("xl/_rels/workbook.xml.rels"))) : /* @__PURE__ */ new Map();
  const shared = zip.has("xl/sharedStrings.xml") ? find(parseXml(String(await zip.read("xl/sharedStrings.xml"))), "si").map((si) => textOf(si, /* @__PURE__ */ new Set(["rPh", "phoneticPr"]))) : [];
  const blocks = [];
  const sheets = find(wb, "sheet");
  for (const [i, sh] of sheets.entries()) {
    checkAbort(signal);
    const target = rels.get(sh.a["r:id"]) || `worksheets/sheet${i + 1}.xml`;
    const part = joinPart("xl", target);
    if (!zip.has(part)) continue;
    const ws = parseXml(String(await zip.read(part)));
    const rows = [];
    for (const r of find(ws, "row")) {
      const row = [];
      let next = 0;
      for (const c of kids(r, "c")) {
        const at = colIndex(c.a.r);
        const col = at >= 0 ? at : next;
        next = col + 1;
        if (col >= TABLE_COLS_MAX) continue;
        const v = textOf(kid(c, "v"));
        const t = c.a.t;
        row[col] = t === "s" ? shared[Number(v)] ?? "" : t === "inlineStr" ? textOf(kid(c, "is"), /* @__PURE__ */ new Set(["rPh"])) : t === "b" ? v === "1" ? "TRUE" : "FALSE" : v;
      }
      rows.push(Array.from(row, (x) => x ?? ""));
      if (rows.length > TABLE_ROWS_MAX + 50) break;
    }
    const table = markdownTable(rows);
    blocks.push(`## ${sh.a.name || `工作表 ${i + 1}`}`, table || "（空表）");
  }
  if (!blocks.length) throw new Error("Excel 文档里没有工作表");
  return joinBlocks(blocks);
}
async function pptxToMarkdown(zip, signal) {
  if (!zip.has("ppt/presentation.xml")) throw new Error("不是 PowerPoint 文档（缺少 ppt/presentation.xml）");
  const pres = parseXml(String(await zip.read("ppt/presentation.xml")));
  const rels = zip.has("ppt/_rels/presentation.xml.rels") ? relsOf(String(await zip.read("ppt/_rels/presentation.xml.rels"))) : /* @__PURE__ */ new Map();
  let parts = find(pres, "p:sldId").map((s2) => rels.get(s2.a["r:id"])).filter(Boolean).map((t) => joinPart("ppt", t));
  if (!parts.length) parts = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const blocks = [];
  const para = (p) => (p.c || []).map((x) => typeof x === "string" ? "" : x.n === "a:r" || x.n === "a:fld" ? textOf(kid(x, "a:t")) : x.n === "a:br" ? "\n" : "").join("").trim();
  const walk = (el, out) => {
    for (const x of el.c || []) {
      if (typeof x === "string") continue;
      if (x.n === "a:tbl") {
        out.push(markdownTable(kids(x, "a:tr").map((tr) => kids(tr, "a:tc").map((tc) => find(tc, "a:p").map(para).filter(Boolean).join(" ")))));
        continue;
      }
      if (x.n === "a:p") {
        const t = para(x);
        if (t) out.push(t);
        continue;
      }
      if (x.n === "mc:Fallback") continue;
      walk(x, out);
    }
  };
  for (const [i, part] of parts.entries()) {
    checkAbort(signal);
    if (!zip.has(part)) continue;
    const out = [];
    walk(parseXml(String(await zip.read(part))), out);
    blocks.push(`## 第 ${i + 1} 页`, ...out.length ? out : ["（本页无文字）"]);
  }
  if (!blocks.length) throw new Error("PowerPoint 文档里没有幻灯片");
  return joinBlocks(blocks);
}
async function odtToMarkdown(zip) {
  if (!zip.has("content.xml")) throw new Error("不是 OpenDocument 文档（缺少 content.xml）");
  const root = parseXml(String(await zip.read("content.xml")));
  const office = find(root, "office:text")[0];
  if (!office) throw new Error("OpenDocument 文档没有正文（office:text）");
  const inline = (el) => (el.c || []).map((x) => {
    if (typeof x === "string") return x;
    switch (x.n) {
      case "text:s":
        return " ".repeat(Math.min(50, Number(x.a["text:c"] || 1)));
      case "text:tab":
        return " ";
      case "text:line-break":
        return "\n";
      case "text:note":
      case "office:annotation":
      case "text:bookmark-ref":
        return "";
      default:
        return inline(x);
    }
  }).join("");
  const blocks = [];
  const parentOf = new Map(find(root, "style:style").map((st) => [st.a["style:name"], st.a["style:parent-style-name"] || ""]));
  const isTitle = (name) => {
    for (let n = name, i = 0; n && i < 5; i++, n = parentOf.get(n)) if (/^title$/i.test(n)) return true;
    return false;
  };
  const usesTitle = find(office, "text:p").some((p) => isTitle(p.a["text:style-name"]));
  const walk = (el, depth = 0) => {
    for (const x of el.c || []) {
      if (typeof x === "string") continue;
      if (x.n === "text:h") {
        const t = inline(x).trim();
        const lv = Math.max(1, Number(x.a["text:outline-level"] || 1)) + (usesTitle ? 1 : 0);
        if (t) blocks.push(`${"#".repeat(Math.min(6, lv))} ${t.replace(/\n+/g, " ")}`);
      } else if (x.n === "text:p") {
        const t = inline(x).trim();
        if (t) blocks.push(isTitle(x.a["text:style-name"]) ? `# ${t.replace(/\n+/g, " ")}` : t);
      } else if (x.n === "text:list") {
        for (const item of kids(x, "text:list-item")) {
          const before = blocks.length;
          walk(item, depth + 1);
          if (blocks.length > before) blocks[before] = `${"  ".repeat(depth)}- ${blocks[before]}`;
        }
      } else if (x.n === "table:table") {
        const rows = find(x, "table:table-row").map((r) => {
          const row = [];
          for (const c of kids(r).filter((c2) => c2.n === "table:table-cell" || c2.n === "table:covered-table-cell")) {
            const t2 = find(c, "text:p").map((p) => inline(p).trim()).filter(Boolean).join(" ");
            const rep = Math.min(TABLE_COLS_MAX, Number(c.a["table:number-columns-repeated"] || 1));
            for (let i = 0; i < rep && row.length < TABLE_COLS_MAX; i++) row.push(i ? "" : t2);
          }
          return row;
        });
        const t = markdownTable(rows);
        if (t) blocks.push(t);
      } else if (x.n === "office:annotation" || x.n === "text:tracked-changes" || x.n === "text:sequence-decls") continue;
      else walk(x, depth);
    }
  };
  walk(office);
  return joinBlocks(blocks);
}
function decodeText(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (b[0] === 239 && b[1] === 187 && b[2] === 191) return b.subarray(3).toString("utf8");
  if (b[0] === 255 && b[1] === 254) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 254 && b[1] === 255) return new TextDecoder("utf-16be").decode(b.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(b);
    } catch {
      return b.toString("utf8");
    }
  }
}
function parseCsv(text2) {
  const first = text2.split(/\r?\n/, 1)[0] || "";
  const count = (ch) => first.split(ch).length - 1;
  const sep2 = [",", "	", ";"].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text2.length; i++) {
    const ch = text2[i];
    if (quoted) {
      if (ch === '"') {
        if (text2[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep2) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text2[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length > TABLE_ROWS_MAX + 50) break;
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
var RTF_SKIP = /* @__PURE__ */ new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "themedata", "colorschememapping", "datastore", "latentstyles", "rsidtbl", "listtable", "listoverridetable", "generator", "xmlnstbl", "mmathPr", "header", "footer", "headerl", "headerr", "headerf", "footerl", "footerr", "footerf", "filetbl", "revtbl", "pgdsctbl", "fldinst", "bkmkstart", "bkmkend", "footnote", "annotation", "atnid", "atnauthor", "xe", "tc", "shppict", "nonshppict", "protusertbl", "wgrffmtfilter", "defchp", "defpap"]);
var CODEPAGE = { 936: "gbk", 54936: "gb18030", 950: "big5", 932: "shift_jis", 949: "euc-kr", 1252: "windows-1252", 1251: "windows-1251", 1250: "windows-1250", 65001: "utf-8", 10008: "gb18030" };
function rtfToText(input) {
  const src = Buffer.isBuffer(input) ? input.toString("latin1") : String(input);
  if (!/^\s*\{\\rtf/.test(src)) throw new Error("不是有效的 RTF 文档（缺少 {\\rtf 文件头）");
  let decoder = new TextDecoder("gbk");
  let out = "";
  let bytes = [];
  const flush = () => {
    if (bytes.length) {
      out += decoder.decode(Uint8Array.from(bytes));
      bytes = [];
    }
  };
  const stack = [];
  let skip = false, uc = 1, pendingSkip = 0, i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === "{") {
      flush();
      stack.push({ skip, uc });
      i++;
      continue;
    }
    if (ch === "}") {
      flush();
      const st = stack.pop();
      if (st) {
        skip = st.skip;
        uc = st.uc;
      }
      i++;
      continue;
    }
    if (ch === "\\") {
      const nx = src[i + 1];
      if (nx === "'") {
        const hex = src.slice(i + 2, i + 4);
        i += 4;
        if (pendingSkip > 0) {
          pendingSkip--;
          continue;
        }
        if (!skip && /^[0-9a-fA-F]{2}$/.test(hex)) bytes.push(parseInt(hex, 16));
        continue;
      }
      if (nx === "*") {
        skip = true;
        i += 2;
        continue;
      }
      if (nx === "\\" || nx === "{" || nx === "}") {
        flush();
        if (!skip) out += nx;
        i += 2;
        continue;
      }
      if (nx === "~") {
        flush();
        if (!skip) out += " ";
        i += 2;
        continue;
      }
      if (nx === "-" || nx === "_") {
        i += 2;
        continue;
      }
      if (nx === "\n" || nx === "\r") {
        flush();
        if (!skip) out += "\n";
        i += 2;
        continue;
      }
      const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i + 1, i + 50));
      if (!m) {
        i += 2;
        continue;
      }
      i += 1 + m[0].length;
      const word = m[1], arg = m[2] === void 0 ? null : Number(m[2]);
      flush();
      if (RTF_SKIP.has(word)) {
        skip = true;
        continue;
      }
      if (word === "ansicpg" && arg && CODEPAGE[arg]) {
        try {
          decoder = new TextDecoder(CODEPAGE[arg]);
        } catch {
        }
        continue;
      }
      if (word === "uc") {
        uc = arg ?? 1;
        continue;
      }
      if (word === "u") {
        if (!skip) out += String.fromCodePoint(arg < 0 ? arg + 65536 : arg);
        pendingSkip = uc;
        continue;
      }
      if (skip) continue;
      if (word === "par" || word === "sect" || word === "row") out += "\n\n";
      else if (word === "line") out += "\n";
      else if (word === "tab" || word === "cell") out += " ";
      else if (word === "emdash") out += "—";
      else if (word === "endash") out += "–";
      else if (word === "lquote") out += "‘";
      else if (word === "rquote") out += "’";
      else if (word === "ldblquote") out += "“";
      else if (word === "rdblquote") out += "”";
      else if (word === "bullet") out += "•";
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (pendingSkip > 0) {
      pendingSkip--;
      i++;
      continue;
    }
    if (!skip) {
      flush();
      out += ch;
    }
    i++;
  }
  flush();
  return out.split(/\n{2,}/).map((s2) => s2.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n\n") + "\n";
}
function run2(file, args, { signal, timeout = TOOL_TIMEOUT_MS, cwd } = {}) {
  return new Promise((resolve2, reject) => {
    execFile3(file, args, { timeout, maxBuffer: 32 * 1024 * 1024, signal, cwd, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" } }, (error, stdout, stderr) => {
      if (signal?.aborted || error?.name === "AbortError") return reject(abortError());
      if (error) return reject(new Error(String(stderr || error.message).trim().split("\n").slice(-3).join(" ").slice(0, 300) || (error.killed ? "超时" : `退出码 ${error.code}`)));
      resolve2({ stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}
var PDF_PY = `import sys
p = sys.argv[1]
def out(t):
    sys.stdout.write(t)
try:
    import fitz
    d = fitz.open(p)
    out("\\n\\n".join(pg.get_text() for pg in d)); sys.exit(0)
except ImportError:
    pass
try:
    import pdfplumber
    with pdfplumber.open(p) as d:
        out("\\n\\n".join((pg.extract_text() or "") for pg in d.pages)); sys.exit(0)
except ImportError:
    pass
try:
    import pypdf
    r = pypdf.PdfReader(p)
    out("\\n\\n".join((pg.extract_text() or "") for pg in r.pages)); sys.exit(0)
except ImportError:
    pass
sys.exit(3)
`;
var CJK_END = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]$/;
var CJK_START = /^[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;
function pdfTextToMarkdown(text2) {
  const out = [];
  for (const block of String(text2).replace(/\f/g, "\n\n").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const max = Math.max(0, ...lines.map((l) => l.length));
    let cur = "", last = 0;
    for (const l of lines) {
      if (cur && (/[。！？；：:!?]$/.test(cur) || last < 0.8 * max)) {
        out.push(cur);
        cur = "";
      }
      cur = !cur ? l : cur + (CJK_END.test(cur) && CJK_START.test(l) ? "" : " ") + l;
      last = l.length;
    }
    if (cur) out.push(cur);
  }
  return out.join("\n\n") + "\n";
}
function linesToMarkdown(text2) {
  return String(text2).replace(/\f/g, "\n").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n\n") + "\n";
}
var TOOLS = {
  async anydoc(src, dir, o) {
    const bin = findCommand("anydoc", o);
    if (!bin) return null;
    const out = join4(dir, "anydoc.md");
    await run2(bin, [src, "-o", out], o);
    return readFile4(out, "utf8");
  },
  async pdftotext(src, dir, o) {
    const bin = findCommand("pdftotext", o);
    if (!bin) return null;
    const out = join4(dir, "pdftotext.txt");
    await run2(bin, ["-enc", "UTF-8", src, out], o);
    return pdfTextToMarkdown(await readFile4(out, "utf8"));
  },
  async python(src, dir, o) {
    const script = join4(dir, "pdf_text.py");
    await writeFile3(script, PDF_PY);
    const tried = [];
    const list = pythonCandidates({ ...o.python || {}, dataDir: o.dataDir || "" });
    for (const c of list) {
      checkAbort(o.signal);
      if (!c.path) continue;
      try {
        const { stdout } = await run2(c.path, [script, src], o);
        return pdfTextToMarkdown(stdout);
      } catch (error) {
        if (error.name === "AbortError") throw error;
        tried.push(c.path);
      }
    }
    return null;
  },
  async textutil(src, _dir, o) {
    if ((o.platform || process.platform) !== "darwin") return null;
    const bin = findCommand("textutil", o) || (existsSync4("/usr/bin/textutil") && o.searchPath === void 0 ? "/usr/bin/textutil" : "");
    if (!bin) return null;
    const { stdout } = await run2(bin, ["-convert", "txt", "-stdout", src], o);
    return linesToMarkdown(stdout);
  },
  async antiword(src, _dir, o) {
    const bin = findCommand("antiword", o);
    if (!bin) return null;
    const { stdout } = await run2(bin, ["-m", "UTF-8.txt", src], o);
    return linesToMarkdown(stdout);
  },
  async catdoc(src, _dir, o) {
    const bin = findCommand("catdoc", o);
    if (!bin) return null;
    const { stdout } = await run2(bin, ["-d", "utf-8", src], o);
    return linesToMarkdown(stdout);
  },
  async soffice(src, dir, o) {
    const bin = findCommand("soffice", o) || findCommand("libreoffice", o);
    if (!bin) return null;
    const outDir = join4(dir, "soffice");
    await run2(bin, ["--headless", "--convert-to", "txt:Text (encoded):UTF8", "--outdir", outDir, src], o);
    const files = (await readdir2(outDir).catch(() => [])).filter((f) => f.endsWith(".txt"));
    if (!files.length) throw new Error("没有输出");
    return linesToMarkdown(await readFile4(join4(outDir, files[0]), "utf8"));
  }
};
var TOOL_LABEL = { anydoc: "anydoc", pdftotext: "pdftotext", python: "Python（fitz / pdfplumber / pypdf）", textutil: "textutil", antiword: "antiword", catdoc: "catdoc", soffice: "LibreOffice" };
function missingToolHint(ext, platform = process.platform) {
  if (ext === "pdf") {
    const poppler = platform === "darwin" ? "brew install poppler" : platform === "win32" ? "下载 poppler for Windows 并把 bin 目录加入 PATH" : "sudo apt install poppler-utils（或 dnf install poppler-utils）";
    return `本机没有可转 PDF 的工具。任选其一安装后重试：① pdftotext（${poppler}）；② Python 库 pypdf（${platform === "win32" ? "py -m pip install pypdf" : "python3 -m pip install pypdf"}）。也可以在 WPS / Word 里把 PDF 另存为 .docx 再导入；扫描件要先 OCR。`;
  }
  if (ext === "doc") {
    const tools = platform === "darwin" ? "macOS 自带的 textutil 本该可用，请确认 /usr/bin/textutil 存在" : platform === "win32" ? "安装 LibreOffice 并把 soffice 加入 PATH" : "sudo apt install antiword（或 catdoc / libreoffice）";
    return `.doc（Word 97-2003）需要外部工具才能转：${tools}。最简单的办法是在 Word / WPS 里另存为 .docx 再导入。`;
  }
  return `不支持的格式 .${ext || "?"}，请另存为 .docx / .md / .txt 再导入。`;
}
async function runTools(chain, buffer, name, o) {
  const dir = await mkdtemp(join4(tmpdir(), "gongwen-convert-"));
  const failures = [];
  try {
    const src = join4(dir, `source.${extOf(name) || "bin"}`);
    await writeFile3(src, buffer);
    for (const tool of chain) {
      checkAbort(o.signal);
      try {
        const md = await TOOLS[tool](src, dir, o);
        if (md === null) continue;
        if (!String(md).trim()) {
          failures.push(`${TOOL_LABEL[tool]}：结果为空`);
          continue;
        }
        return { markdown: String(md), tool };
      } catch (error) {
        if (error.name === "AbortError" || o.signal?.aborted) throw abortError();
        failures.push(`${TOOL_LABEL[tool]}：${String(error.message || error).slice(0, 300)}`);
      }
    }
    return { markdown: "", failures };
  } finally {
    await rm2(dir, { recursive: true, force: true });
  }
}
var ZIP_CONVERTERS = { docx: docxToMarkdown, xlsx: xlsxToMarkdown, pptx: pptxToMarkdown, odt: odtToMarkdown };
var FORMAT_LABEL = { pdf: "PDF 文档", doc: "Word 97-2003 文档", docx: "Word 文档", xlsx: "Excel 表格", pptx: "PowerPoint 演示文稿", odt: "OpenDocument 文档", rtf: "RTF 文档", csv: "CSV 表格" };
async function convertBuiltin(buffer, name, { signal } = {}) {
  checkAbort(signal);
  const ext = extOf(name);
  if (TEXT_EXTS.includes(ext)) return decodeText(buffer);
  if (ext === "csv") return `${markdownTable(parseCsv(decodeText(buffer).replace(/^\uFEFF/, ""))) || ""}
`;
  if (ext === "rtf") return rtfToText(buffer);
  const fn = ZIP_CONVERTERS[ext];
  if (!fn) return null;
  const zip = openZip(buffer, { signal });
  const md = await fn(zip, signal);
  checkAbort(signal);
  return md;
}
async function convertToMarkdown(buffer, name, opts = {}) {
  const { signal } = opts;
  checkAbort(signal);
  const ext = extOf(name);
  const label2 = FORMAT_LABEL[ext] || `.${ext || "?"} 文件`;
  let builtinError = null;
  if (BUILTIN_EXTS.includes(ext)) {
    try {
      return await convertBuiltin(buffer, name, opts);
    } catch (error) {
      if (error.name === "AbortError" || signal?.aborted) throw abortError();
      builtinError = error;
    }
    const r2 = TEXT_EXTS.includes(ext) || ext === "csv" ? { markdown: "", failures: [] } : await runTools(["anydoc"], buffer, name, opts);
    if (r2.markdown) return r2.markdown;
    throw new Error(`${label2}转换失败：${String(builtinError.message || builtinError).slice(0, 300)}${r2.failures.length ? `；${r2.failures.join("；")}` : ""}`);
  }
  const chain = TOOL_CHAIN[ext];
  if (!chain) throw new Error(missingToolHint(ext, opts.platform));
  const r = await runTools(chain, buffer, name, opts);
  if (r.markdown) return r.markdown;
  if (!r.failures.length) throw new Error(missingToolHint(ext, opts.platform));
  throw new Error(`${label2}转换失败：${r.failures.join("；")}`.slice(0, 1500));
}
async function extractPlainText(buffer, name, opts = {}) {
  const md = await convertToMarkdown(buffer, name, opts);
  return md.split("\n").filter((l) => !/^\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(l)).map((l) => l.replace(/^#{1,6}\s+/, "").replace(/^\s*[-*+]\s+/, "").replace(/^\|\s*|\s*\|$/g, "").replace(/\s*(?<!\\)\|\s*/g, "  ").replace(/\\\|/g, "|")).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
function converterStatus({ searchPath, platform = process.platform, pythonHasPdf = false } = {}) {
  const o = { searchPath, platform };
  const have = {
    anydoc: Boolean(findCommand("anydoc", o)),
    pdftotext: Boolean(findCommand("pdftotext", o)),
    python: Boolean(pythonHasPdf),
    textutil: platform === "darwin" && Boolean(findCommand("textutil", o) || searchPath === void 0 && existsSync4("/usr/bin/textutil")),
    antiword: Boolean(findCommand("antiword", o)),
    catdoc: Boolean(findCommand("catdoc", o)),
    soffice: Boolean(findCommand("soffice", o) || findCommand("libreoffice", o))
  };
  const rows = [{ formats: BUILTIN_EXTS.filter((e) => e !== "markdown").map((e) => `.${e}`).join(" "), via: "内置（无需安装）", ok: true }];
  for (const [ext, chain] of Object.entries(TOOL_CHAIN)) {
    const tool = chain.find((t) => have[t]);
    rows.push({ formats: `.${ext}`, via: tool ? TOOL_LABEL[tool] : "", ok: Boolean(tool), ...tool ? {} : { hint: missingToolHint(ext, platform) } });
  }
  return rows;
}

// src/server/presets.mjs
var import_yaml4 = __toESM(require_dist(), 1);
import { readFile as readFile5, mkdir as mkdir4, writeFile as writeFile4, rename as rename3, readdir as readdir3, rm as rm3 } from "node:fs/promises";
import { existsSync as existsSync5 } from "node:fs";
import { join as join5 } from "node:path";
import { createHash as createHash2 } from "node:crypto";

// src/server/sources-core.mjs
var SOURCES_FILE = "sources.yaml";
var SOURCE_TYPES = ["folder-of-doc", "fts", "mcp", "http-kb", "preset-samples", "host-tool"];
var TYPE_LABEL = { "folder-of-doc": "本稿资料", fts: "本地文件库", mcp: "MCP 数据源", "http-kb": "HTTP 知识库", "preset-samples": "范文", "host-tool": "联网" };
var RECORD_TYPE = { "folder-of-doc": "doc", fts: "local", mcp: "zzk", "http-kb": "http", "preset-samples": "sample", "host-tool": "web" };
var RECORD_LABEL = { doc: "本稿资料", local: "本地", zzk: "知识库", http: "HTTP 知识库", sample: "范文", web: "联网" };
var SINGLETON_TYPES = ["folder-of-doc", "preset-samples", "host-tool"];
var SEARCH_TYPES = ["folder-of-doc", "fts", "mcp", "http-kb"];
var SECRET_TYPES = ["mcp", "http-kb"];
var EXCLUDE_TYPES = ["fts", "mcp", "http-kb"];
var SOURCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
var ZZK_MODES = ["hybrid", "semantic", "keyword"];
var MCP_PRESETS = ["weknora", "generic"];
var HTTP_PROVIDERS = ["dify", "ragflow", "fastgpt", "custom"];
var HTTP_PROVIDER_LABEL = { dify: "Dify", ragflow: "RAGFlow", fastgpt: "FastGPT", custom: "通用 REST" };
var HTTP_METHODS = ["GET", "POST"];
var HTTP_CUSTOM_DEFAULTS = { method: "POST", body_template: '{"query": "{{query}}", "top_k": "{{top_k}}"}', result_path: "results", title_field: "title", content_field: "content", score_field: "score" };
var SENSITIVE_HEADERS = ["authorization", "proxy-authorization", "cookie", "x-api-key", "api-key", "apikey", "x-auth-token", "x-access-token", "x-token"];
var HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
var PARAM_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
var TOOL_NAME_RE = /^[A-Za-z0-9_.:/-]{1,128}$/;
var DEFAULT_INCLUDE = ["**/*.md"];
var DEFAULT_LOCAL_ROOT = "";
var LIMITS = { sources: 20, roots: 10, include: 12, exclude: 30, name: 40, path: 500, url: 500, datasets: 10, headers: 10, header: 1e3, template: 4e3, field: 200, extra: 2e3 };
var DEFAULT_EXCLUDE = {
  fts: ["**/log.md", "**/log.sync-conflict-*", "**/*.sync-conflict-*", "**/_staging/**", "**/副本*"],
  mcp: ["**/*-xlsx.md", "**/*.xlsx.md"],
  "http-kb": []
};
var MATERIAL_PICK = { doc: 5, local: 6, zzk: 6, wiki: 3, http: 6 };
var SNIPPET_MAX = 300;
var MATERIALS_MAX_CHARS = 6e3;
var isObj2 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var str3 = (v) => typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
var clip = (v, n) => str3(v).slice(0, n);
function defaultSources() {
  return [
    { id: "doc", type: "folder-of-doc", name: "本稿资料", enabled: true },
    { id: "local", type: "fts", name: "本地文件库", enabled: false, roots: DEFAULT_LOCAL_ROOT ? [DEFAULT_LOCAL_ROOT] : [], include: ["**/*.md"], exclude: [...DEFAULT_EXCLUDE.fts] },
    { id: "zzk", type: "mcp", name: "MCP 知识库", enabled: false, url: "", mode: "hybrid", wiki: true, exclude: [...DEFAULT_EXCLUDE.mcp] },
    { id: "sample", type: "preset-samples", name: "范文", enabled: true },
    { id: "web", type: "host-tool", name: "联网", enabled: false }
  ];
}
function normalizeSources(raw) {
  const problems = [];
  if (raw === void 0 || raw === null) return { sources: defaultSources(), problems };
  if (!Array.isArray(raw)) return { sources: defaultSources(), problems: ["sources.yaml 应是一个列表，已按出厂登记读取"] };
  const out = [];
  const ids = /* @__PURE__ */ new Set();
  const singles = /* @__PURE__ */ new Set();
  for (const item of raw.slice(0, LIMITS.sources)) {
    if (!isObj2(item)) {
      problems.push("sources.yaml 里有一项不是键值表，已忽略");
      continue;
    }
    const id = str3(item.id);
    if (!SOURCE_ID_RE.test(id)) {
      problems.push(`数据源 ID「${id.slice(0, 40)}」不合法（小写字母、数字、连字符），已忽略`);
      continue;
    }
    if (ids.has(id)) {
      problems.push(`数据源 ID「${id}」重复，后一项已忽略`);
      continue;
    }
    const type = str3(item.type);
    if (!SOURCE_TYPES.includes(type)) {
      problems.push(`数据源「${id}」的类型「${type.slice(0, 40)}」不认识，已忽略`);
      continue;
    }
    if (SINGLETON_TYPES.includes(type) && singles.has(type)) {
      problems.push(`「${TYPE_LABEL[type]}」只能登记一个，「${id}」已忽略`);
      continue;
    }
    ids.add(id);
    if (SINGLETON_TYPES.includes(type)) singles.add(type);
    const enabled = typeof item.enabled === "boolean" ? item.enabled : typeof item.always === "boolean" ? item.always : typeof item.default === "boolean" ? item.default : type !== "host-tool";
    const src = { id, type, name: clip(item.name, LIMITS.name) || TYPE_LABEL[type], enabled: type === "folder-of-doc" ? true : enabled };
    if (type === "fts") {
      src.roots = (Array.isArray(item.roots) ? item.roots : item.roots ? [item.roots] : []).map((r) => clip(r, LIMITS.path)).filter(Boolean).slice(0, LIMITS.roots);
      src.include = (Array.isArray(item.include) ? item.include : item.include ? [item.include] : []).map((r) => clip(r, 200)).filter(Boolean).slice(0, LIMITS.include);
      if (!src.include.length) src.include = [...DEFAULT_INCLUDE];
      if (!src.roots.length && src.enabled) problems.push(`「${src.name}」没有填根目录，检索时跳过`);
      src.exclude = excludeList(item.exclude, "fts");
    }
    if (type === "mcp") {
      src.url = clip(item.url, LIMITS.url);
      if (src.url && !/^https?:\/\/[^\s]+$/i.test(src.url)) {
        problems.push(`「${src.name}」的端点地址不是 http(s) 地址，已按未配置处理`);
        src.url = "";
      }
      src.mode = ZZK_MODES.includes(str3(item.mode)) ? str3(item.mode) : "hybrid";
      src.wiki = typeof item.wiki === "boolean" ? item.wiki : true;
      src.exclude = excludeList(item.exclude, "mcp");
      Object.assign(src, mcpFields(item, problems, src.name));
      if (src.mcp_preset === "generic" && src.enabled && !src.tool_name) problems.push(`「${src.name}」还没有绑定检索工具，检索时跳过`);
    }
    if (type === "http-kb") {
      Object.assign(src, httpKbFields(item, problems, src.name));
      src.exclude = excludeList(item.exclude, "http-kb");
      if (src.enabled && !src.url) problems.push(`「${src.name}」没有填服务地址，检索时跳过`);
    }
    out.push(src);
  }
  if (!out.some((s2) => s2.type === "folder-of-doc")) {
    out.unshift(defaultSources()[0]);
    problems.push("缺少「本稿资料」一项（它总是启用），已补在最前");
  }
  return { sources: out, problems };
}
function checkSourceRows(rows) {
  const problems = [];
  if (!Array.isArray(rows) || !rows.length) return ["没有要保存的数据源"];
  const ids = /* @__PURE__ */ new Set();
  const singles = /* @__PURE__ */ new Set();
  for (const r of rows) {
    const id = str3(r?.id);
    if (!SOURCE_ID_RE.test(id)) {
      problems.push(`数据源 ID「${id.slice(0, 40)}」不合法：只能用小写字母、数字、连字符，1–40 位`);
      continue;
    }
    if (ids.has(id)) problems.push(`数据源 ID「${id}」重复`);
    ids.add(id);
    if (!SOURCE_TYPES.includes(r.type)) {
      problems.push(`数据源「${id}」类型不认识`);
      continue;
    }
    if (SINGLETON_TYPES.includes(r.type)) {
      if (singles.has(r.type)) problems.push(`「${TYPE_LABEL[r.type]}」只能登记一个`);
      singles.add(r.type);
    }
    if (!str3(r.name)) problems.push(`数据源「${id}」缺名称`);
    if (r.type === "fts" && r.enabled && !(r.roots || []).some((x) => str3(x))) problems.push(`「${str3(r.name) || id}」启用前至少要填一个根目录`);
    if (r.type === "mcp" && str3(r.url) && !/^https?:\/\/[^\s]+$/i.test(str3(r.url))) problems.push(`「${str3(r.name) || id}」的端点地址要以 http:// 或 https:// 开头`);
    const label2 = str3(r.name) || id;
    if (r.type === "mcp") {
      const p = [];
      const f = mcpFields(r, p, label2);
      problems.push(...p);
      if (f.mcp_preset === "generic" && r.enabled && !f.tool_name) problems.push(`「${label2}」启用前要先绑定一个只读检索工具（tool_name）`);
    }
    if (r.type === "http-kb") {
      const p = [];
      const f = httpKbFields(r, p, label2);
      problems.push(...p);
      if (r.enabled && !str3(r.url)) problems.push(`「${label2}」启用前要填服务地址`);
      if (r.enabled && f.provider !== "custom" && !f.dataset_ids.length) problems.push(`「${label2}」启用前要填知识库 ID（dataset_ids）`);
    }
  }
  if (!singles.has("folder-of-doc")) problems.push("「本稿资料」不能删除（它总是启用）");
  return problems;
}
function excludeList(raw, type) {
  if (raw === void 0 || raw === null) return [...DEFAULT_EXCLUDE[type] || []];
  return [...new Set((Array.isArray(raw) ? raw : [raw]).map((r) => clip(r, 200)).filter(Boolean))].slice(0, LIMITS.exclude);
}
var isHttpUrl = (v) => /^https?:\/\/[^\s]+$/i.test(v);
function mcpFields(item, problems = [], label2 = "") {
  const raw = str3(item?.mcp_preset);
  if (raw && !MCP_PRESETS.includes(raw)) problems.push(`「${label2}」的 MCP 接法「${raw.slice(0, 40)}」不认识，已按 weknora 读取`);
  const preset = MCP_PRESETS.includes(raw) ? raw : "weknora";
  if (preset !== "generic") return { mcp_preset: preset };
  const out = { mcp_preset: "generic", tool_name: "", query_param: "query", limit_param: "", extra_args: {} };
  const tool = str3(item.tool_name);
  if (tool && !TOOL_NAME_RE.test(tool)) problems.push(`「${label2}」的检索工具名「${tool.slice(0, 60)}」不合法，已按未绑定处理`);
  else out.tool_name = tool;
  const q = str3(item.query_param);
  if (q && !PARAM_RE.test(q)) problems.push(`「${label2}」的检索词参数名「${q.slice(0, 60)}」不合法，已改用 query`);
  else if (q) out.query_param = q;
  const l = str3(item.limit_param);
  if (l && !PARAM_RE.test(l)) problems.push(`「${label2}」的条数参数名「${l.slice(0, 60)}」不合法，已不传条数`);
  else out.limit_param = l;
  if (item.extra_args !== void 0 && item.extra_args !== null) {
    if (!isObj2(item.extra_args)) problems.push(`「${label2}」的固定参数 extra_args 应是键值表，已忽略`);
    else if (JSON.stringify(item.extra_args).length > LIMITS.extra) problems.push(`「${label2}」的固定参数 extra_args 超过 ${LIMITS.extra} 字，已忽略`);
    else out.extra_args = JSON.parse(JSON.stringify(item.extra_args));
  }
  return out;
}
function httpKbFields(item, problems = [], label2 = "") {
  const prov = str3(item?.provider);
  if (prov && !HTTP_PROVIDERS.includes(prov)) problems.push(`「${label2}」的服务类型「${prov.slice(0, 40)}」不认识，已按通用 REST 读取`);
  const provider = HTTP_PROVIDERS.includes(prov) ? prov : "custom";
  let url = clip(item?.url, LIMITS.url);
  if (url && !isHttpUrl(url)) {
    problems.push(`「${label2}」的服务地址要以 http:// 或 https:// 开头，已按未配置处理`);
    url = "";
  }
  const ids = Array.isArray(item?.dataset_ids) ? item.dataset_ids : item?.dataset_ids ? [item.dataset_ids] : item?.dataset_id ? [item.dataset_id] : [];
  const dataset_ids = [...new Set(ids.map((v) => clip(v, 200)).filter(Boolean))].slice(0, LIMITS.datasets);
  const k = Number(item?.top_k);
  const top_k = Number.isInteger(k) && k >= 1 && k <= 20 ? k : 6;
  if (item?.top_k !== void 0 && item?.top_k !== null && top_k !== k) problems.push(`「${label2}」的 top_k 要是 1–20 的整数，已改用 6`);
  const out = { provider, url, dataset_ids, top_k };
  if (provider !== "custom") return out;
  const m = str3(item.method).toUpperCase();
  out.method = HTTP_METHODS.includes(m) ? m : HTTP_CUSTOM_DEFAULTS.method;
  if (m && !HTTP_METHODS.includes(m)) problems.push(`「${label2}」的请求方法只能是 GET 或 POST，已改用 POST`);
  out.headers = {};
  if (item.headers !== void 0 && item.headers !== null) {
    if (!isObj2(item.headers)) problems.push(`「${label2}」的 headers 应是键值表，已忽略`);
    else for (const [name, value] of Object.entries(item.headers).slice(0, LIMITS.headers)) {
      const v = typeof value === "string" || typeof value === "number" ? String(value) : "";
      if (!HEADER_NAME_RE.test(name) || /[\r\n]/.test(v) || v.length > LIMITS.header) {
        problems.push(`「${label2}」的请求头「${String(name).slice(0, 40)}」不合法，已忽略`);
        continue;
      }
      if (SENSITIVE_HEADERS.includes(name.toLowerCase()) && !v.includes("{{api_key}}")) {
        problems.push(`「${label2}」的请求头「${name}」写了明文密钥，已忽略：密钥请填在「API Key」里，头里写 {{api_key}} 占位`);
        continue;
      }
      out.headers[name] = v;
    }
  }
  const tpl = item.body_template === void 0 || item.body_template === null ? "" : isObj2(item.body_template) || Array.isArray(item.body_template) ? JSON.stringify(item.body_template) : str3(item.body_template);
  out.body_template = HTTP_CUSTOM_DEFAULTS.body_template;
  if (tpl) {
    let ok = tpl.length <= LIMITS.template;
    if (ok) {
      try {
        JSON.parse(tpl);
      } catch {
        ok = false;
      }
    }
    if (ok) out.body_template = tpl;
    else problems.push(`「${label2}」的 Body 模板不是合法 JSON（或超过 ${LIMITS.template} 字），已改用出厂模板`);
  }
  for (const key of ["result_path", "title_field", "content_field", "score_field"]) {
    const v = item[key] === void 0 || item[key] === null ? HTTP_CUSTOM_DEFAULTS[key] : clip(item[key], LIMITS.field);
    if (v && !parsePath(v)) {
      problems.push(`「${label2}」的 ${key}「${v.slice(0, 60)}」不是合法的取值路径（如 data.records、segment.content），已清空`);
      out[key] = "";
    } else out[key] = v;
  }
  return out;
}
var BAD_KEYS = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
function parsePath(path) {
  const p = String(path ?? "").trim();
  if (!p) return [];
  if (p.length > LIMITS.field) return null;
  const parts = [];
  for (const seg of p.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    if (!seg || BAD_KEYS.has(seg) || !/^[A-Za-z0-9_$@:-]+$/.test(seg)) return null;
    parts.push(seg);
  }
  return parts;
}
function getPath(obj, path) {
  const parts = Array.isArray(path) ? path : parsePath(path);
  if (!parts) return void 0;
  let cur = obj;
  for (const k of parts) {
    if (cur === null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, k)) return void 0;
    cur = cur[k];
  }
  return cur;
}
function excludedBy(path, patterns = []) {
  const p = String(path || "").split("\\").join("/").replace(/^\.?\/+/, "");
  if (!p) return "";
  for (const pat of patterns || []) {
    const g = String(pat || "").trim();
    if (!g) continue;
    if (globToRegExp(g.includes("/") ? g : `**/${g}`).test(p)) return g;
  }
  return "";
}
function excludeRuleFor(path) {
  return String(path || "").split("\\").join("/").replace(/^\.?\/+/, "").replace(/[*?]/g, "?").slice(0, 200);
}
function globToRegExp(glob) {
  let re = "";
  const g = String(glob);
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      if (g[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}
var STOP_WORDS = ["关于", "请帮", "帮我", "起草", "一篇", "一份", "写一", "撰写", "修改", "润色", "改写", "情况", "有关", "进行", "我们", "你们", "他们", "这个", "那个", "一下", "内容", "材料", "文章", "汇报", "报告", "工作", "方面", "以及", "需要", "要求", "注意", "按照", "根据", "已经", "可以", "我的", "本稿", "第一", "第二", "第三"];
var SPLIT_CHARS = /[的了和与及在对把将被从向给为是也就都而并或等请帮我你他她它这那每各该其此些个吗呢吧啊着过]/;
function extractTerms(text2, max = 12) {
  const whole = [];
  const grams = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (list, t) => {
    const k = t.toLowerCase();
    if (t.length >= 2 && !seen.has(k) && !STOP_WORDS.includes(t)) {
      seen.add(k);
      list.push(t);
    }
  };
  for (const run3 of String(text2 ?? "").match(/[\u4e00-\u9fff]+|[A-Za-z0-9][A-Za-z0-9._-]+/g) || []) {
    if (!/^[\u4e00-\u9fff]+$/.test(run3)) {
      push(whole, run3);
      continue;
    }
    for (let piece of run3.split(SPLIT_CHARS)) {
      for (const w of STOP_WORDS) piece = piece.split(w).join(" ");
      for (const p of piece.split(" ")) {
        if (p.length <= 4) push(whole, p);
        else for (let i = 0; i + 3 <= p.length; i++) push(grams, p.slice(i, i + 3));
      }
    }
  }
  return [...whole, ...grams].slice(0, max);
}
function snippetAround(text2, terms, max = SNIPPET_MAX) {
  const t = String(text2 ?? "").replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\](\([^)]*\))?/g, "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  let at = -1;
  for (const term of terms || []) {
    const i = t.toLowerCase().indexOf(String(term).toLowerCase());
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const start = Math.max(0, Math.min(at < 0 ? 0 : at - Math.floor(max / 4), t.length - max));
  return `${start ? "…" : ""}${t.slice(start, start + max - (start ? 1 : 0) - 1)}…`;
}
var recordKey = (r) => `${r.type}\0${r.path || r.title || ""}\0${r.locator || ""}`;
function mergeRecords(existing, incoming, fetchedAt) {
  const list = Array.isArray(existing) ? existing.filter(isObj2) : [];
  const keys = new Set(list.map((r) => recordKey({ type: r.type || r.source, path: r.path, title: r.title, locator: r.locator })));
  let n = list.reduce((m, r) => Math.max(m, Number(String(r.id || "").replace(/^s/, "")) || 0), 0);
  const added = [];
  for (const e of incoming) {
    const k = recordKey(e);
    if (keys.has(k)) continue;
    keys.add(k);
    const rec = { id: `s${++n}`, type: e.type, source: e.type };
    if (e.title) rec.title = clip(e.title, 300);
    if (e.path) rec.path = clip(e.path, 1e3);
    rec.ref = clip(refOf(e), 1e3);
    rec.locator = clip(e.locator, 200);
    if (e.quote) rec.quote = clip(e.quote, SNIPPET_MAX);
    rec.mode = clip(e.mode, 40);
    if (e.source_id) rec.source_id = e.source_id;
    rec.fetched_at = fetchedAt;
    rec.layer = "fact";
    list.push(rec);
    added.push(rec);
  }
  return { list, added };
}
function refOf(e) {
  const where = e.path || e.title || "";
  return [where, e.locator].filter(Boolean).join(" · ");
}
var citeOf = (e) => `〔${RECORD_LABEL[e.type] || e.type}${e.mode === "wiki" ? "·wiki" : ""}·${refOf(e)}〕`;
function materialText(m) {
  const head = `【资料·${m.name}】`;
  if (m.status === "unavailable") return `${head}${m.reason || "不可用"}。本次没有带入这一处的资料；这不等于「没有相关资料」，需要时提示用户到设置页「数据源」处理，不要编造。`;
  const catalog = m.catalog?.length ? `本稿资料目录：${m.catalog.slice(0, 30).join("、")}${m.catalog.length > 30 ? ` 等 ${m.catalog.length} 个` : ""}` : "";
  if (!m.entries?.length) return [`${head}${m.reason || `按「${m.query || "（无检索词）"}」检索${m.mode ? `（${m.mode}）` : ""}，没有命中`}。`, catalog].filter(Boolean).join("\n");
  return [
    `${head}按「${m.query}」检索${m.mode ? `（${m.mode}）` : ""}，带入 ${m.entries.length} 条。用到其中的事实、数字时在回复里注明方括号里的出处；没给出处的说法不要当事实写进正文。`,
    catalog,
    ...m.entries.map((e, i) => `${i + 1}. ${citeOf(e)}${e.heading ? `（${e.heading}）` : ""}${e.quote}`),
    m.reason ? `（${m.reason}）` : ""
  ].filter(Boolean).join("\n");
}

// src/server/toolnames.mjs
var TOOL_NAMES = { get: "get_document", propose: "propose_changes", search: "search_local", review: "submit_review" };
var TOOL_PREFIXES = ["gongwen-desk__", "mcp__gongwen_desk__gongwen_desk__"];
var TOOL_ROLES = {
  get_document: { what: "读稿工具", frag: "document" },
  propose_changes: { what: "提修改工具", frag: "changes" },
  search_local: { what: "查已有稿件的检索工具", frag: "local" },
  submit_review: { what: "交核实清单工具", frag: "review" }
};
function encodeToolName(name) {
  return String(name).replace(/_/g, "_u");
}
function toolRef(name) {
  const r = TOOL_ROLES[name];
  if (!r) throw new Error(`unknown tool ${name}`);
  return `${r.what}（名字含 \`${r.frag}\`，如 \`${name}\` 或 \`${encodeToolName(name)}\`）`;
}
var TOOL_MISSING_MARK = "本轮没拿到写作台工具";
var TOOL_MISSING_REPLY = `${TOOL_MISSING_MARK}：写作台会改用无工具模式，请点「用无工具模式重发本轮」；原因见设置页「Hermes 运行时」`;
var CHANGES_FENCE = "gongwen-changes";
var REVIEW_FENCE = "gongwen-review";
function toolNameRule(names) {
  const sample = TOOL_NAMES.get;
  const list = names.map((n) => `\`${TOOL_ROLES[n].frag}\`（${TOOL_ROLES[n].what}）`).join(" / ");
  return [
    `宿主显示的工具名可能带前缀，名字里的下划线可能被编码成 \`_u\`：\`${sample}\` 会显示为 \`${encodeToolName(sample)}\`，`,
    `完整名可能是 ${TOOL_PREFIXES.map((p) => `\`${p}${encodeToolName(sample)}\``).join(" 或 ")}。`,
    `按 ${list} 这几个片段认写作台的工具，不要因为找不到一字不差的名字就认为工具缺失。`,
    `确实一个都对不上时，只对用户说一句「${TOOL_MISSING_REPLY}」，不要给用户布置任何排查步骤。`
  ].join("");
}

// src/server/preset-core.mjs
var PRESETS_DIR = "presets";
var BLANK_ID = "blank";
var PRESET_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
var RULE_LEVELS = ["must", "should"];
var RULE_CHECKS = ["program", "model"];
var RULE_LEVEL_LABEL = { must: "必须", should: "建议" };
var DEFAULT_SAMPLE_POLICY = { pick: 2, by: "similarity", excerpt_chars: 1500 };
var CONTEXT_MAX_CHARS = 14e3;
var INSTRUCTIONS_MAX = 2e4;
var ITEM_TEXT_MAX = 2e4;
var SAMPLE_ITEM_MAX = 4e3;
var LIMITS2 = { skeleton: 60, rules: 80, patterns: 40, samples: 50, basis: 5, text: 500, quote: 300 };
var isObj3 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var s = (v) => typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
var clip2 = (v, n) => s(v).slice(0, n);
function normalizeBasis(raw) {
  if (!isObj3(raw)) return null;
  const out = { sample: clip2(raw.sample, 200), at: clip2(raw.at, 100), quote: clip2(raw.quote, LIMITS2.quote) };
  if (typeof raw.verified === "boolean") out.verified = raw.verified;
  return out.sample || out.quote ? out : null;
}
var basisList = (raw) => (Array.isArray(raw) ? raw : raw ? [raw] : []).map(normalizeBasis).filter(Boolean).slice(0, LIMITS2.basis);
function normalizePreset(raw, id = "") {
  const problems = [];
  const r = isObj3(raw) ? raw : {};
  if (raw !== void 0 && raw !== null && !isObj3(raw)) problems.push("preset.yaml 应是一组键值，已按空预设读取");
  const name = clip2(r.name, 60) || id;
  let ext = r.extends === null || r.extends === void 0 ? "" : s(r.extends);
  if (ext && !PRESET_ID_RE.test(ext)) {
    problems.push(`extends「${ext.slice(0, 40)}」不是合法的预设 ID，已忽略`);
    ext = "";
  }
  if (ext && ext === id) {
    problems.push("extends 不能指向自己，已忽略");
    ext = "";
  }
  const skeleton = [];
  for (const item of Array.isArray(r.skeleton) ? r.skeleton : []) {
    const it = typeof item === "string" ? { title: item } : item;
    const title = clip2(it?.title, 100);
    if (!title) {
      problems.push("skeleton 里有一项缺 title，已忽略");
      continue;
    }
    const level = Number.isInteger(it.level) && it.level >= 1 && it.level <= 3 ? it.level : 1;
    const out = { title, level };
    const note = clip2(it.note, 200);
    if (note) out.note = note;
    const basis = basisList(it.basis);
    if (basis.length) out.basis = basis;
    skeleton.push(out);
  }
  if (skeleton.length > LIMITS2.skeleton) {
    problems.push(`skeleton 超过 ${LIMITS2.skeleton} 项，只取前 ${LIMITS2.skeleton} 项`);
    skeleton.length = LIMITS2.skeleton;
  }
  const rules = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of Array.isArray(r.rules) ? r.rules : []) {
    const text2 = clip2(item?.text, LIMITS2.text);
    if (!text2) {
      problems.push("rules 里有一条缺 text，已忽略");
      continue;
    }
    let rid = clip2(item.id, 40) || `rule-${rules.length + 1}`;
    while (seen.has(rid)) rid = `${rid}-2`;
    seen.add(rid);
    const level = RULE_LEVELS.includes(s(item.level)) ? s(item.level) : "should";
    if (item.level !== void 0 && !RULE_LEVELS.includes(s(item.level))) problems.push(`规则 ${rid} 的 level「${s(item.level).slice(0, 20)}」不认识（可选 must/should），按 should`);
    const check = RULE_CHECKS.includes(s(item.check)) ? s(item.check) : "model";
    const out = { id: rid, text: text2, level, check };
    const basis = basisList(item.basis);
    if (basis.length) out.basis = basis;
    rules.push(out);
  }
  if (rules.length > LIMITS2.rules) {
    problems.push(`rules 超过 ${LIMITS2.rules} 条，只取前 ${LIMITS2.rules} 条`);
    rules.length = LIMITS2.rules;
  }
  const title_patterns = [];
  for (const item of Array.isArray(r.title_patterns) ? r.title_patterns : []) {
    const it = typeof item === "string" ? { text: item } : item;
    const text2 = clip2(it?.text, 200);
    if (!text2) continue;
    const out = { text: text2 };
    const example = clip2(it.example, 200);
    if (example) out.example = example;
    const basis = basisList(it.basis);
    if (basis.length) out.basis = basis;
    title_patterns.push(out);
  }
  title_patterns.length = Math.min(title_patterns.length, LIMITS2.patterns);
  const style = isObj3(r.style) ? r.style : {};
  const measured = isObj3(style.measured) ? style.measured : {};
  const samples = (Array.isArray(r.samples) ? r.samples : []).map((v) => s(v)).filter((v) => /^samples\/[^/\\]+\.md$/.test(v) && !v.includes(".."));
  if ((Array.isArray(r.samples) ? r.samples.length : 0) !== samples.length) problems.push("samples 里有不在 samples/ 下或不是 .md 的路径，已忽略");
  const sp = isObj3(r.sample_policy) ? r.sample_policy : {};
  const sample_policy = {
    pick: Number.isInteger(sp.pick) && sp.pick >= 0 && sp.pick <= 5 ? sp.pick : DEFAULT_SAMPLE_POLICY.pick,
    by: s(sp.by) || DEFAULT_SAMPLE_POLICY.by,
    excerpt_chars: Number.isInteger(sp.excerpt_chars) && sp.excerpt_chars >= 200 && sp.excerpt_chars <= 4e3 ? sp.excerpt_chars : DEFAULT_SAMPLE_POLICY.excerpt_chars
  };
  const roles = isObj3(r.roles) ? r.roles : {};
  return {
    value: { id, name, extends: ext, skeleton, rules, title_patterns, style: { params_ref: s(style.params_ref), measured }, samples: samples.slice(0, LIMITS2.samples), sample_policy, roles },
    problems
  };
}
function presetChain(id, all) {
  const chain = [];
  const seen = [];
  let cur = id;
  while (cur) {
    if (seen.includes(cur)) {
      const err = new Error(`文体预设继承成环：${[...seen, cur].join(" → ")}`);
      err.code = "extends_cycle";
      throw err;
    }
    seen.push(cur);
    const p = all.get(cur);
    if (!p) {
      if (cur === id) {
        const err = new Error(`找不到文体预设「${id}」`);
        err.code = "not_found";
        throw err;
      }
      chain.push({ missing: cur });
      break;
    }
    chain.push(p);
    cur = p.extends;
  }
  return chain.reverse();
}
function resolvePresetChain(id, all) {
  const chain = presetChain(id, all);
  const problems = chain.filter((p) => p.missing).map((p) => `继承的父预设「${p.missing}」不存在，从这里往上不再继承`);
  const layers = chain.filter((p) => !p.missing);
  const out = { id, name: "", extends: "", layers: layers.map((p) => ({ id: p.id, name: p.name })), skeleton: [], rules: [], title_patterns: [], style: { params_ref: "", measured: {} }, samples: [], sample_policy: { ...DEFAULT_SAMPLE_POLICY }, roles: {}, fields: {}, problems };
  for (const p of layers) {
    for (const item of p.skeleton) {
      const i = out.skeleton.findIndex((x) => x.title === item.title);
      if (i >= 0) out.skeleton[i] = { ...item, from: p.id };
      else out.skeleton.push({ ...item, from: p.id });
    }
    for (const rule of p.rules) {
      const i = out.rules.findIndex((x) => x.id === rule.id);
      if (i >= 0) out.rules[i] = { ...rule, from: p.id };
      else out.rules.push({ ...rule, from: p.id });
    }
    for (const t of p.title_patterns) if (!out.title_patterns.some((x) => x.text === t.text)) out.title_patterns.push({ ...t, from: p.id });
    if (Object.keys(p.style.measured || {}).length) {
      out.style.measured = p.style.measured;
      out.fields.measured = p.id;
    }
    if (p.style.params_ref) {
      out.style.params_ref = p.style.params_ref;
      out.fields.params_ref = p.id;
    }
    if (p.sample_policy) {
      out.sample_policy = { ...p.sample_policy };
      out.fields.sample_policy = p.id;
    }
    for (const [role, conf] of Object.entries(p.roles || {})) {
      if (!isObj3(conf)) continue;
      const cur = out.roles[role] || {};
      for (const [k, v] of Object.entries(conf)) {
        cur[k] = v;
        out.fields[`roles.${role}.${k}`] = p.id;
      }
      out.roles[role] = cur;
    }
  }
  const self = layers.at(-1);
  out.name = self?.name || id;
  out.extends = self?.extends || "";
  for (const p of [...layers].reverse()) for (const path of p.samples) out.samples.push({ preset: p.id, path });
  return out;
}
var HEADING_LINE = /^(#{1,6})\s+(.*)$/;
var OUTLINE_L1 = /^\s*[一二三四五六七八九十]{1,3}、\S/;
var OUTLINE_L2 = /^\s*[（(][一二三四五六七八九十]{1,3}[）)]\S/;
var outlineLevel = (line) => {
  const t = String(line).trim();
  if (!t || t.length > 50) return 0;
  return OUTLINE_L1.test(t) ? 1 : OUTLINE_L2.test(t) ? 2 : 0;
};
var isStructureLine = (line) => HEADING_LINE.test(line) || outlineLevel(line) > 0;
var TABLE_LINE = /^\s*\|.*\|\s*$/;
var TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
var BULLET_LINE = /^\s*[-*+]\s+\S/;
var ORDERED_LINE = /^\s*\d+[.)]\s+\S/;
var SENTENCE_END = /[。！？；!?;]/;
var CN_NUMBER_RE = /(?<![\d.,])[〇零一二三四五六七八九十百千万亿两]+(?=[个年月日号项人次元届条家场名位天期批类所座台种篇份成倍%％万亿千百])/g;
var ARABIC_NUMBER_RE = /\d+(?:[.,]\d+)*/g;
function plainLine(line) {
  return line.replace(/^#{1,6}\s+/, "").replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/^\s*>\s?/, "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[|*_`~]/g, "");
}
var countChars = (text2) => (String(text2).match(/[^\s]/g) || []).length;
var round1 = (n) => Math.round(n * 10) / 10;
function sampleStats(md) {
  const text2 = String(md ?? "").replace(/\r\n?/g, "\n");
  const lines = text2.split("\n");
  const headings = { h1: 0, h2: 0, h3: 0, h4: 0 };
  let tables = 0;
  let bullets = 0;
  let ordered = 0;
  let inTable = false;
  const outline = { l1: 0, l2: 0 };
  const proseLines = [];
  let chars = 0;
  for (const line of lines) {
    const hm = line.match(HEADING_LINE);
    if (hm) {
      const lv = hm[1].length;
      headings[lv >= 4 ? "h4" : `h${lv}`]++;
      chars += countChars(plainLine(line));
      inTable = false;
      proseLines.push("");
      continue;
    }
    if (TABLE_LINE.test(line) || inTable && TABLE_SEP.test(line)) {
      if (!inTable) tables++;
      inTable = true;
      if (!TABLE_SEP.test(line)) chars += countChars(plainLine(line));
      proseLines.push("");
      continue;
    }
    inTable = false;
    const ol = outlineLevel(line);
    if (ol) outline[`l${ol}`]++;
    if (BULLET_LINE.test(line)) bullets++;
    else if (ORDERED_LINE.test(line)) ordered++;
    chars += countChars(plainLine(line));
    proseLines.push(plainLine(line));
  }
  const paragraphs2 = proseLines.join("\n").split(/\n\s*\n/).filter((b) => b.trim()).length;
  const prose = proseLines.filter((l) => l.trim()).join("\n");
  const sentences = [];
  let buf = "";
  for (const ch of prose) {
    if (ch === "\n") {
      if (buf.trim()) sentences.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
    if (SENTENCE_END.test(ch)) {
      if (buf.trim()) sentences.push(buf.trim());
      buf = "";
    }
  }
  if (buf.trim()) sentences.push(buf.trim());
  const lens = sentences.map(countChars).filter((n) => n > 0);
  const sentence_len = lens.length ? round1(lens.reduce((a, b) => a + b, 0) / lens.length) : 0;
  const arabic = (prose.match(ARABIC_NUMBER_RE) || []).length + headingsText(lines, ARABIC_NUMBER_RE);
  const chinese = (prose.match(CN_NUMBER_RE) || []).length + headingsText(lines, CN_NUMBER_RE);
  const style = !arabic && !chinese ? "none" : arabic >= 2 * chinese ? "arabic" : chinese >= 2 * arabic ? "chinese" : "mixed";
  return {
    chars,
    paragraphs: paragraphs2,
    sentences: lens.length,
    sentence_len,
    headings,
    outline,
    table: tables > 0,
    tables,
    list: bullets + ordered > 0,
    bullets,
    ordered,
    numbers: { arabic, chinese, style },
    openers: openers(sentences)
  };
}
function headingsText(lines, re) {
  let n = 0;
  for (const line of lines) {
    const m = line.match(HEADING_LINE);
    if (m) n += (m[2].match(re) || []).length;
  }
  return n;
}
function openers(sentences) {
  const counts = /* @__PURE__ */ new Map();
  for (const sen of sentences) {
    const han = (sen.match(/^[\u4e00-\u9fff]+/) || [""])[0];
    for (let len = 2; len <= 4; len++) if (han.length >= len) counts.set(han.slice(0, len), (counts.get(han.slice(0, len)) || 0) + 1);
  }
  const cands = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[0].length - a[0].length || b[1] - a[1] || a[0].localeCompare(b[0]));
  const kept = [];
  for (const [t, n] of cands) if (!kept.some((k) => k.text.startsWith(t) && k.count === n)) kept.push({ text: t, count: n });
  return kept.sort((a, b) => b.count - a.count || b.text.length - a.text.length || a.text.localeCompare(b.text)).slice(0, 8);
}
function aggregateMeasured(list) {
  const stats = list.filter(Boolean);
  if (!stats.length) return {};
  const range = (key) => {
    const v = stats.map((x) => x[key]);
    return [Math.min(...v), Math.max(...v)];
  };
  const opener = /* @__PURE__ */ new Map();
  for (const st of stats) for (const o of st.openers || []) opener.set(o.text, (opener.get(o.text) || 0) + o.count);
  const nums = stats.reduce((a, st) => ({ arabic: a.arabic + st.numbers.arabic, chinese: a.chinese + st.numbers.chinese }), { arabic: 0, chinese: 0 });
  return {
    samples: stats.length,
    chars: range("chars"),
    sentence_len: range("sentence_len"),
    headings: { h1: range2(stats, "h1"), h2: range2(stats, "h2"), h3: range2(stats, "h3") },
    outline: { l1: rangeOf(stats, (st) => st.outline?.l1 || 0), l2: rangeOf(stats, (st) => st.outline?.l2 || 0) },
    table: stats.filter((st) => st.table).length,
    list: stats.filter((st) => st.list).length,
    numbers: !nums.arabic && !nums.chinese ? "none" : nums.arabic >= 2 * nums.chinese ? "arabic" : nums.chinese >= 2 * nums.arabic ? "chinese" : "mixed",
    openers: [...opener].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([text2, count]) => ({ text: text2, count }))
  };
}
var range2 = (stats, k) => rangeOf(stats, (x) => x.headings[k]);
var rangeOf = (stats, f) => {
  const v = stats.map(f);
  return [Math.min(...v), Math.max(...v)];
};
function measuredText(m) {
  if (!m || !m.samples) return "";
  const NUM2 = { arabic: "以阿拉伯数字为主", chinese: "以汉字数字为主", mixed: "阿拉伯数字与汉字数字混用", none: "基本不出现数字" };
  const r = (v) => Array.isArray(v) ? v[0] === v[1] ? `${v[0]}` : `${v[0]}–${v[1]}` : String(v);
  const lines = [
    `据 ${m.samples} 篇范文统计（程序计算，不经模型）：`,
    `篇幅 ${r(m.chars)} 字；平均句长 ${r(m.sentence_len)} 字。`,
    m.headings ? `标题：一级 ${r(m.headings.h1)} 个，二级 ${r(m.headings.h2)} 个，三级 ${r(m.headings.h3)} 个。` : "",
    m.outline ? `序号标题：「一、」级 ${r(m.outline.l1)} 个，「（一）」级 ${r(m.outline.l2)} 个。` : "",
    `表格：${m.table ? `${m.table} 篇用了` : "范文均未使用"}；列表符号：${m.list ? `${m.list} 篇用了` : "范文均未使用"}。`,
    `数字写法：${NUM2[m.numbers] || m.numbers}。`,
    m.openers?.length ? `常用起句：${m.openers.map((o) => `「${o.text}」(${o.count})`).join("、")}。` : ""
  ];
  return lines.filter(Boolean).join("\n");
}
function keywords2(text2) {
  const out = /* @__PURE__ */ new Set();
  for (const run3 of String(text2 ?? "").match(/[\u4e00-\u9fff]+|[A-Za-z0-9]{2,}/g) || []) {
    if (/^[\u4e00-\u9fff]+$/.test(run3)) {
      for (let i = 0; i + 2 <= run3.length; i++) out.add(run3.slice(i, i + 2));
    } else out.add(run3.toLowerCase());
  }
  for (const stop of ["关于", "情况", "有关", "工作", "汇报", "报告", "的汇", "的报"]) out.delete(stop);
  return out;
}
function pickSamples(samples, { title = "", project = "", brief = "" } = {}, pick = DEFAULT_SAMPLE_POLICY.pick) {
  const kw = keywords2(`${title} ${project} ${brief}`);
  const scored = samples.map((smp, i) => {
    const heads = String(smp.text ?? "").split("\n").filter(isStructureLine).join(" ");
    const hay = `${smp.path} ${heads}`;
    const hits = [...kw].filter((k) => hay.toLowerCase().includes(k));
    return { ...smp, score: hits.length, hits, i };
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, Math.max(0, pick)).map(({ i, ...rest }) => rest);
}
function sampleExcerpt(md, chars = DEFAULT_SAMPLE_POLICY.excerpt_chars) {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  const structure = lines.filter(isStructureLine).map((l) => l.trim()).slice(0, 30);
  const blocks = lines.join("\n").split(/\n\s*\n/).map((b) => b.trim()).filter((b) => b && !isStructureLine(b));
  const picked = [];
  let used = 0;
  for (const b of blocks) {
    if (used + b.length > chars) {
      if (!picked.length) picked.push(`${b.slice(0, chars)}…`);
      break;
    }
    picked.push(b);
    used += b.length;
  }
  return { structure, excerpt: picked.join("\n\n"), truncated: picked.length < blocks.length };
}
var CONTEXT_LABEL = { role: "角色指令", skeleton: "文体骨架", rules: "硬规则", style: "文风参数", sample: "范文节选", lexicon: "口径条目", materials: "资料", tools: "检索工具说明" };
var MATERIAL_STATUS = { ok: "已命中", empty: "没有命中", unavailable: "不可用" };
var preview = (t) => String(t).replace(/\s+/g, " ").trim().slice(0, 300);
function buildContextPack({ base = "", preset = null, sampleTexts: sampleTexts2 = /* @__PURE__ */ new Map(), doc = {}, off = [], maxChars = CONTEXT_MAX_CHARS, materials = null, materialsNote = "" } = {}) {
  const offSet = new Set(off);
  const items = [];
  const add = (id, kind, source, text2, extra = {}) => items.push({ id, kind, label: CONTEXT_LABEL[kind], source, text: text2, chars: text2.length, preview: preview(text2), enabled: !extra.placeholder && (extra.locked || !offSet.has(id)), ...extra });
  add("role", "role", "roles.yaml + roles/<角色>.md + 本稿 meta.yaml", base, { locked: true, note: "本稿 ID、当前角色、工具用法；不可取消" });
  const pid = preset?.id || BLANK_ID;
  const pdir = `presets/${pid}/preset.yaml`;
  let skel = (preset?.skeleton || []).map((k) => ({ ...k }));
  const skelText = (list) => [
    "【文体骨架】本文体的正文按以下结构写（标题措辞可按本稿内容调整，层级与顺序照此）：",
    ...list.map((k, i) => `${"  ".repeat((k.level || 1) - 1)}${i + 1}. ${k.title}${k.note ? `（${k.note}）` : ""}`)
  ].join("\n");
  if (skel.length) add("skeleton", "skeleton", layerSource(preset, preset.skeleton), skelText(skel));
  let musts = (preset?.rules || []).filter((r) => r.level === "must");
  let shoulds = (preset?.rules || []).filter((r) => r.level !== "must");
  const rulesText = () => ["【硬规则】起草与修改都要遵守（「必须」不得违反）：", ...[...musts, ...shoulds].map((r) => `- [${RULE_LEVEL_LABEL[r.level] || r.level}] ${r.text}`)].join("\n");
  if (musts.length + shoulds.length) add("rules", "rules", layerSource(preset, preset.rules), rulesText());
  const patterns = preset?.title_patterns || [];
  const mtext = measuredText(preset?.style?.measured);
  if (mtext || patterns.length) {
    const text2 = ["【文风参数】", mtext, patterns.length ? `标题句式：${patterns.map((p) => `「${p.text}」${p.example ? `（例：${p.example}）` : ""}`).join("；")}` : ""].filter(Boolean).join("\n");
    add("style", "style", `${pdir} style.measured${patterns.length ? " + title_patterns" : ""}`, text2, preset?.style?.params_ref ? { note: `参数卡引用 ${preset.style.params_ref} 本期只登记、不读取` } : {});
  }
  if (preset?.samples?.length && (preset.sample_policy?.pick ?? DEFAULT_SAMPLE_POLICY.pick) > 0) {
    const pool = preset.samples.map((smp) => ({ ...smp, text: sampleTexts2.get(`${smp.preset}/${smp.path}`) ?? "" })).filter((smp) => smp.text);
    const chosen = pickSamples(pool, doc, preset.sample_policy?.pick ?? DEFAULT_SAMPLE_POLICY.pick);
    chosen.forEach((smp, i) => {
      const ex = sampleExcerpt(smp.text, preset.sample_policy?.excerpt_chars ?? DEFAULT_SAMPLE_POLICY.excerpt_chars);
      let text2 = [
        `【范文节选 ${i + 1}】${smp.path.replace(/^samples\//, "")}（只学结构与写法，事实与数字不得照搬）`,
        ex.structure.length ? `结构：
${ex.structure.join("\n")}` : "",
        `节选：
${ex.excerpt}${ex.truncated ? "\n……（以下略）" : ""}`
      ].filter(Boolean).join("\n");
      if (text2.length > SAMPLE_ITEM_MAX) text2 = `${text2.slice(0, SAMPLE_ITEM_MAX - 1)}…`;
      add(`sample:${smp.preset}/${smp.path}`, "sample", `presets/${smp.preset}/${smp.path}`, text2, { note: smp.score ? `标题关键字命中 ${smp.score} 个：${smp.hits.slice(0, 6).join("、")}` : "无关键字命中，按范文顺序选入" });
    });
  }
  add("lexicon", "lexicon", "口径库（未接入起草）", "", { placeholder: true, note: "口径库还没有接入起草上下文包（目前只用于自动校验的专名口径），本块为空" });
  if (materials) {
    for (const m of materials) {
      add(m.id, "materials", `${m.name}（${m.sourceId}，${TYPE_LABEL[m.sourceType] || m.sourceType}）`, materialText(m), {
        status: m.status,
        entries: m.entries.map((e) => ({ ...e })),
        block: m,
        note: `${MATERIAL_STATUS[m.status] || m.status}${m.entries.length ? ` ${m.entries.length} 条` : ""}${m.status === "unavailable" ? `：${m.reason}` : m.reason ? `；${m.reason}` : ""}`
      });
    }
  } else add("materials", "materials", "数据源登记（sources.yaml）", "", { placeholder: true, note: materialsNote || "本次没有检索资料" });
  add("tools", "tools", "插件 MCP 工具登记", [
    "【可用检索工具】",
    // #42 不写死原名：宿主显示的是编码名（search_ulocal 等），按片段认
    `- ${toolRef(TOOL_NAMES.search)}：在稿件仓库已有稿件的正文里查说法，返回片段与稿件 ID；查不到就照实说，不要编。`,
    "- 本地文件库与 MCP 知识库的命中已按数据源顺序列在「资料」块里（每条方括号里是出处）；本次你不能再自行检索这两处，资料块里没有的就说没查到，不要编。"
  ].join("\n"));
  const header = `以下是本稿文体「${preset?.name || "空白"}」的上下文包（写作台按设计 §7.4 拼装；用户可在「引用内容」里查看与临时增减）。`;
  const live = () => items.filter((i) => i.enabled && i.kind !== "role");
  const blocks = () => live().reduce((n, i) => n + i.text.length, 0);
  const full = () => {
    const on = live();
    return base.length + (on.length ? 2 + header.length + on.reduce((n, i) => n + 2 + i.text.length, 0) : 0);
  };
  const over = () => blocks() > maxChars || full() > INSTRUCTIONS_MAX;
  const excess = () => Math.max(blocks() - maxChars, full() - INSTRUCTIONS_MAX);
  const noteOn = (it, s2) => {
    it.note = `${it.note ? `${it.note}；` : ""}${s2}`;
  };
  const byId = (id) => items.find((i) => i.id === id && i.enabled);
  const matLive = () => items.filter((i) => i.kind === "materials" && i.enabled && i.block && i.entries.length);
  const matChars = () => items.filter((i) => i.kind === "materials" && i.enabled).reduce((n, i) => n + i.text.length, 0);
  const dropEntry = (it) => {
    it.entries.pop();
    it.cut = (it.cut || 0) + 1;
    if (it.entries.length) it.text = materialText({ ...it.block, entries: it.entries });
    else it.enabled = false;
  };
  while (matChars() > MATERIALS_MAX_CHARS && matLive().length) dropEntry(matLive().at(-1));
  for (const it of [...items].reverse()) {
    if (!over()) break;
    if (!it.enabled || it.kind !== "sample") continue;
    const cut3 = excess();
    if (it.text.length - cut3 >= 400) {
      it.text = `${it.text.slice(0, it.text.length - cut3 - 1)}…`;
      noteOn(it, "超出上下文上限，已截短");
    } else {
      it.enabled = false;
      noteOn(it, "超出上下文上限，本次未带入");
    }
  }
  while (over() && matLive().length) dropEntry(matLive().at(-1));
  for (const it of items) if (it.cut) noteOn(it, `超出资料或上下文上限，已截去末尾 ${it.cut} 条${it.enabled ? "" : "，本块本次未带入"}`);
  const rulesIt = byId("rules");
  const skelIt = byId("skeleton");
  const cut2 = { should: 0, must: 0, skel: 0, notes: false };
  const syncRules = () => {
    if (!rulesIt) return;
    if (musts.length + shoulds.length) rulesIt.text = rulesText();
    else rulesIt.enabled = false;
  };
  const syncSkel = () => {
    if (!skelIt) return;
    if (skel.length) skelIt.text = skelText(skel);
    else skelIt.enabled = false;
  };
  if (rulesIt?.enabled) while (over() && shoulds.length) {
    shoulds.pop();
    cut2.should++;
    syncRules();
  }
  if (skelIt?.enabled && over() && skel.some((k) => k.note)) {
    skel = skel.map(({ note, ...k }) => k);
    cut2.notes = true;
    syncSkel();
  }
  if (skelIt?.enabled) while (over() && skel.length > 1 && skelIt.text.length > 4e3) {
    skel.pop();
    cut2.skel++;
    syncSkel();
  }
  if (rulesIt?.enabled) while (over() && musts.length) {
    musts.pop();
    cut2.must++;
    syncRules();
  }
  if (skelIt?.enabled) while (over() && skel.length) {
    skel.pop();
    cut2.skel++;
    syncSkel();
  }
  if (rulesIt && (cut2.should || cut2.must)) noteOn(rulesIt, `超出上下文上限，已截去${[cut2.should ? ` ${cut2.should} 条「建议」规则` : "", cut2.must ? `末尾 ${cut2.must} 条「必须」规则` : ""].filter(Boolean).join("、")}${rulesIt.enabled ? "" : "，本块本次未带入"}`);
  if (skelIt && (cut2.notes || cut2.skel)) noteOn(skelIt, `超出上下文上限，已${[cut2.notes ? "去掉各项说明" : "", cut2.skel ? `截去末尾 ${cut2.skel} 项` : ""].filter(Boolean).join("、")}${skelIt.enabled ? "" : "，本块本次未带入"}`);
  for (const kind of ["style", "tools"]) {
    const it = items.find((i) => i.kind === kind && i.enabled);
    if (!it || !over()) continue;
    const c = excess();
    if (kind === "style" && it.text.length - c >= 200) {
      it.text = `${it.text.slice(0, it.text.length - c - 1)}…`;
      noteOn(it, "超出上下文上限，已截短");
    } else {
      it.enabled = false;
      noteOn(it, "超出上下文上限，本次未带入");
    }
  }
  const pack = live().map((i) => i.text);
  let instructions = [base, ...pack.length ? ["", header, ...pack.flatMap((t) => ["", t])] : []].join("\n");
  const role = items[0];
  if (instructions.length > INSTRUCTIONS_MAX) {
    instructions = `${instructions.slice(0, INSTRUCTIONS_MAX - 1)}…`;
    noteOn(role, `运行指令超出 ${INSTRUCTIONS_MAX} 字，已截短`);
  }
  for (const it of items) {
    if (it.text.length > ITEM_TEXT_MAX) {
      it.text = `${it.text.slice(0, ITEM_TEXT_MAX - 1)}…`;
      noteOn(it, `全文超出 ${ITEM_TEXT_MAX} 字，这里只列前 ${ITEM_TEXT_MAX} 字`);
    }
    it.chars = it.text.length;
    it.preview = preview(it.text);
  }
  return { items, instructions };
}
function layerSource(preset, list) {
  const from = [...new Set(list.map((x) => x.from).filter(Boolean))];
  return from.map((id) => `presets/${id}/preset.yaml`).join(" + ") || `presets/${preset.id}/preset.yaml`;
}

// src/server/preset-builtin.mjs
var COMMON_RULES = [
  { id: "gb-levels", text: "结构层次序数依次用「一、」「（一）」「1.」「（1）」，不越级、不混用", level: "must", check: "model" },
  { id: "gb-no-exclamation", text: "公文正文不用感叹号", level: "should", check: "program" },
  { id: "gb-plain", text: "语言准确、简明、庄重，不用口语、网络用语和夸张修辞", level: "should", check: "model" }
];
var BUILTIN_PRESETS = [
  {
    id: "qing-shi",
    name: "请示",
    skeleton: [
      { title: "请示缘由", level: 1, note: "开门见山写明为什么请示：依据、背景与必要性" },
      { title: "请示事项", level: 1, note: "具体写明请求批准或指示的事项，可附可行性与初步方案" },
      { title: "结语", level: 1, note: "另起一段，用「妥否，请批示」「当否，请批复」等请求语收束" }
    ],
    rules: [
      { id: "qs-one-matter", text: "一文一事：一份请示只请示一个事项", level: "must", check: "model" },
      { id: "qs-one-addressee", text: "只主送一个上级机关，不多头请示；不得同时抄送下级机关", level: "must", check: "model" },
      { id: "qs-closing", text: "结语必须是请求语（如「妥否，请批示」「当否，请批复」「以上请示，请予审批」）", level: "must", check: "model" },
      { id: "qs-contact", text: "在附注处注明联系人姓名和联系电话", level: "should", check: "model" },
      { id: "qs-not-report", text: "不得把请示写成报告，也不在请示里夹带报告工作情况的大段内容", level: "should", check: "model" },
      ...COMMON_RULES
    ],
    title_patterns: [
      { text: "关于××××的请示", example: "关于申请××专项经费的请示" },
      { text: "关于××××有关事项的请示", example: "关于调整××工作安排有关事项的请示" }
    ]
  },
  {
    id: "bao-gao",
    name: "报告",
    skeleton: [
      { title: "基本情况", level: 1, note: "概述工作背景、总体进展与主要数据" },
      { title: "主要做法与成效", level: 1, note: "分条写做了什么、取得了什么结果，数据要有出处" },
      { title: "存在的问题", level: 1, note: "实事求是写不足与原因" },
      { title: "下一步工作安排", level: 1, note: "写明措施、责任与时间节点" },
      { title: "结语", level: 1, note: "用「特此报告」收束" }
    ],
    rules: [
      { id: "bg-no-request", text: "报告不得夹带请示事项，需要上级批准的事项另行请示", level: "must", check: "model" },
      { id: "bg-facts", text: "情况与数据必须真实准确，不虚报、不夸大", level: "must", check: "model" },
      { id: "bg-closing", text: "结语一般用「特此报告」", level: "should", check: "model" },
      { id: "bg-problems", text: "问题部分不回避、不空泛，与下一步安排一一对应", level: "should", check: "model" },
      ...COMMON_RULES
    ],
    title_patterns: [
      { text: "关于××××情况的报告", example: "关于××项目推进情况的报告" },
      { text: "关于××××工作的报告", example: "关于××年度安全生产工作的报告" }
    ]
  },
  {
    id: "tong-zhi",
    name: "通知",
    skeleton: [
      { title: "通知缘由", level: 1, note: "写明发文依据与目的，用「现将有关事项通知如下」过渡" },
      { title: "通知事项", level: 1, note: "分条写明任务、时间、地点、对象、方式等具体事项" },
      { title: "执行要求", level: 1, note: "写明组织、落实、报送等要求，必要时附联系人" }
    ],
    rules: [
      { id: "tz-specific", text: "事项要具体明确：写清做什么、谁来做、何时完成、怎样报送", level: "must", check: "model" },
      { id: "tz-meeting", text: "会议通知写明会议名称、时间、地点、参会人员、议题与报名或回执方式", level: "should", check: "model" },
      { id: "tz-closing", text: "结语可用「特此通知」，事项写完自然收束的也可不加", level: "should", check: "model" },
      { id: "tz-issue", text: "印发、转发类通知正文简短，写明印发（转发）对象与执行要求，被印发文件作为附件", level: "should", check: "model" },
      ...COMMON_RULES
    ],
    title_patterns: [
      { text: "关于××××的通知", example: "关于做好××工作的通知" },
      { text: "关于召开××××会议的通知", example: "关于召开××年度工作会议的通知" },
      { text: "关于印发《××××》的通知", example: "关于印发《××管理办法》的通知" }
    ]
  },
  {
    id: "han",
    name: "函",
    skeleton: [
      { title: "发函缘由", level: 1, note: "复函先引来函标题与发文字号（如「你单位《关于××的函》（×〔20××〕×号）收悉」）" },
      { title: "商洽或答复事项", level: 1, note: "写明商洽、询问、请求批准或答复的具体内容" },
      { title: "结语", level: 1, note: "用「请予函复」「特此函告」「此复」等收束" }
    ],
    rules: [
      { id: "han-scope", text: "函用于不相隶属机关之间商洽工作、询问和答复问题、请求批准和答复审批事项", level: "must", check: "model" },
      { id: "han-tone", text: "语气平和得体、开门见山，不用指令性或命令性语言", level: "should", check: "model" },
      { id: "han-reply-ref", text: "复函开头引用来函标题和发文字号", level: "should", check: "model" },
      { id: "han-closing", text: "结语与用途相符：去函用「请予函复」「请研究函复」，告知用「特此函告」，复函用「此复」「特此函复」", level: "should", check: "model" },
      ...COMMON_RULES
    ],
    title_patterns: [
      { text: "关于××××的函", example: "关于商请支持××工作的函" },
      { text: "关于××××的复函", example: "关于××事项的复函" }
    ]
  },
  {
    id: "ji-yao",
    name: "会议纪要",
    skeleton: [
      { title: "会议概况", level: 1, note: "时间、地点、主持人、出席人员与主要议题" },
      { title: "会议议定事项", level: 1, note: "按议题分条写议定的结论与决定" },
      { title: "工作要求", level: 1, note: "写明责任单位、完成时限与落实要求" }
    ],
    rules: [
      { id: "jy-essence", text: "纪要记载会议主要情况和议定事项，提炼要点，不写成流水账式的发言记录", level: "must", check: "model" },
      { id: "jy-owner", text: "议定事项写明责任单位和完成时限", level: "should", check: "model" },
      { id: "jy-voice", text: "常用「会议认为」「会议指出」「会议议定」「会议要求」引领各层意思，用第三人称", level: "should", check: "model" },
      { id: "jy-attendees", text: "出席、列席人员名单写在正文之后或会议概况中，不写主送机关", level: "should", check: "model" },
      ...COMMON_RULES
    ],
    title_patterns: [
      { text: "××××会议纪要", example: "××年第×次办公会议纪要" },
      { text: "关于××××的会议纪要", example: "关于研究××工作的会议纪要" }
    ]
  }
];
var BUILTIN_PRESET_IDS = BUILTIN_PRESETS.map((p) => p.id);

// src/server/presets.mjs
var PRESET_FILE = "preset.yaml";
var BASELINE_FILE = "extracted.yaml";
var SAMPLE_TEXT_EXTS = ["md", "markdown", "txt"];
var SAMPLE_CONVERT_EXTS = ["docx", "doc", "pdf", "rtf", "odt", "xlsx", "pptx", "csv"];
var SAMPLE_MAX_BYTES = 14e5;
var EXTRACT_CHUNK_CHARS = 12e3;
var EXTRACT_MAX_CHUNKS = 8;
var HEADER = [
  "# 公文写作台 · 文体预设（设计文档 §6.3）",
  "# 由设置页「文体预设」维护，也可以手改。保存时只改 name/extends/skeleton/rules/title_patterns/sample_policy，",
  "# 范文入库时改 samples 与 style.measured（程序统计）；其余键（skills/sources/gates/roles/ppt_rules/output）原样保留。",
  "# 插件读取：skeleton、rules、style.measured、title_patterns、samples、extends、roles、gates（闸门）、ppt_rules（派生 PPT 检查）；skills、sources、output 只登记、暂不读取。",
  ""
].join("\n");
function presetTemplate(id, name, ext = "") {
  return {
    id,
    name,
    extends: ext || null,
    skeleton: [],
    rules: [],
    title_patterns: [],
    style: { params_ref: "", measured: {} },
    skills: [],
    samples: [],
    sample_policy: { ...DEFAULT_SAMPLE_POLICY },
    sources: { doc: true, local: true, zzk: true, sample: true, web: false },
    gates: { verify: "optional", polish: "optional", check: "optional", freeze_before_export: false },
    roles: {},
    ppt_rules: [],
    output: { naming: "{date}-{title}", extras: ["写作说明"] }
  };
}
var presetYaml = (id, name, ext = "") => HEADER + import_yaml4.default.stringify(presetTemplate(id, name, ext));
var builtinPresetDoc = (b) => ({ ...presetTemplate(b.id, b.name), skeleton: b.skeleton, rules: b.rules, title_patterns: b.title_patterns });
var builtinYaml = (b) => HEADER + import_yaml4.default.stringify(builtinPresetDoc(b));
async function writeAtomic3(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile4(tmp, content, "utf8");
  await rename3(tmp, file);
}
async function listDir(dir) {
  try {
    return (await readdir3(dir, { withFileTypes: true })).filter((d) => !d.name.startsWith("."));
  } catch {
    return [];
  }
}
var PresetError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
function checkId(id) {
  if (typeof id !== "string" || !PRESET_ID_RE.test(id)) throw new PresetError("invalid_input", `文体预设 ID 不合法：「${String(id).slice(0, 40)}」（小写字母、数字、连字符，1–40 位）`);
  return id;
}
var relDir = (id) => `${PRESETS_DIR}/${id}`;
var hashText = (t) => createHash2("sha256").update(String(t).replace(/\r\n?/g, "\n").trimEnd(), "utf8").digest("hex");
async function loadPresetLib(repo) {
  await repo.ensure();
  const root = join5(repo.root, PRESETS_DIR);
  let created = false;
  let commit = "";
  if (!existsSync5(join5(root, BLANK_ID, PRESET_FILE))) {
    commit = await repo.exclusive(async () => {
      if (existsSync5(join5(root, BLANK_ID, PRESET_FILE))) return "";
      const fresh = !existsSync5(root);
      await mkdir4(join5(root, BLANK_ID, "samples"), { recursive: true });
      await writeFile4(join5(root, BLANK_ID, "samples", ".gitkeep"), "");
      await writeAtomic3(join5(root, BLANK_ID, PRESET_FILE), presetYaml(BLANK_ID, "空白"));
      if (fresh) {
        for (const b of BUILTIN_PRESETS) {
          await mkdir4(join5(root, b.id, "samples"), { recursive: true });
          await writeFile4(join5(root, b.id, "samples", ".gitkeep"), "");
          await writeAtomic3(join5(root, b.id, PRESET_FILE), builtinYaml(b));
        }
      }
      created = true;
      return repo.commit([PRESETS_DIR], "初始化文体预设");
    });
  }
  const all = /* @__PURE__ */ new Map();
  const problems = /* @__PURE__ */ new Map();
  for (const d of await listDir(root)) {
    if (!d.isDirectory() || !PRESET_ID_RE.test(d.name)) continue;
    let raw = null;
    const p = [];
    try {
      const text2 = await readFile5(join5(root, d.name, PRESET_FILE), "utf8");
      try {
        raw = import_yaml4.default.parse(text2);
      } catch (error) {
        p.push(`preset.yaml 不是合法的 YAML（${String(error.message).split("\n")[0].slice(0, 120)}），按空预设读取`);
      }
    } catch {
      continue;
    }
    if (raw && typeof raw === "object" && raw.id !== void 0 && raw.id !== d.name) p.push(`preset.yaml 里的 id「${String(raw.id).slice(0, 40)}」与目录名「${d.name}」不一致，以目录名为准`);
    const norm = normalizePreset(raw, d.name);
    all.set(d.name, norm.value);
    problems.set(d.name, [...p, ...norm.problems]);
  }
  return { all, problems, created, commit };
}
async function readPresetLib(repo) {
  if (existsSync5(join5(repo.root, PRESETS_DIR, BLANK_ID, PRESET_FILE))) {
    const lib = await loadPresetLib(repo);
    return lib;
  }
  const all = /* @__PURE__ */ new Map();
  const problems = /* @__PURE__ */ new Map();
  if (!existsSync5(join5(repo.root, PRESETS_DIR))) {
    for (const b of BUILTIN_PRESETS) {
      all.set(b.id, normalizePreset(builtinPresetDoc(b), b.id).value);
      problems.set(b.id, []);
    }
  }
  for (const d of await listDir(join5(repo.root, PRESETS_DIR))) {
    if (!d.isDirectory() || !PRESET_ID_RE.test(d.name)) continue;
    try {
      const norm = normalizePreset(import_yaml4.default.parse(await readFile5(join5(repo.root, PRESETS_DIR, d.name, PRESET_FILE), "utf8")), d.name);
      all.set(d.name, norm.value);
      problems.set(d.name, norm.problems);
    } catch {
    }
  }
  if (!all.has(BLANK_ID)) {
    all.set(BLANK_ID, normalizePreset(presetTemplate(BLANK_ID, "空白"), BLANK_ID).value);
    problems.set(BLANK_ID, []);
  }
  return { all, problems, created: false, commit: "" };
}
async function presetForDoc(repo, presetId) {
  const lib = await readPresetLib(repo);
  const id = presetId || BLANK_ID;
  try {
    return resolvePresetChain(id, lib.all);
  } catch (error) {
    const blank = resolvePresetChain(BLANK_ID, lib.all);
    blank.problems = [`本稿文体「${id}」${error.code === "not_found" ? "已不存在" : "读不出来"}（${error.message}），按「空白」拼装`, ...blank.problems];
    return blank;
  }
}
function resolveIn(lib, id) {
  try {
    return resolvePresetChain(id, lib.all);
  } catch (error) {
    throw new PresetError(error.code || "invalid_input", error.message);
  }
}
async function presetSamples(repo, id, preset) {
  const dir = join5(repo.root, relDir(id));
  const out = [];
  for (const path of preset.samples) {
    let text2 = "";
    try {
      text2 = await readFile5(join5(dir, path), "utf8");
    } catch {
      out.push({ path, origin: "", missing: true, stats: sampleStats("") });
      continue;
    }
    let stats = null;
    try {
      stats = JSON.parse(await readFile5(join5(dir, `${path}.stats.json`), "utf8"));
    } catch {
      stats = null;
    }
    if (!stats || typeof stats !== "object" || typeof stats.chars !== "number") stats = sampleStats(text2);
    const origin = path.replace(/\.md$/, "");
    out.push({ path, origin: /\.[A-Za-z0-9]{1,8}$/.test(origin.replace(/^samples\//, "")) && existsSync5(join5(dir, origin)) ? origin : "", stats });
  }
  return out;
}
async function readBaseline(repo, id) {
  try {
    const raw = import_yaml4.default.parse(await readFile5(join5(repo.root, relDir(id), BASELINE_FILE), "utf8")) || {};
    const norm = normalizePreset({ skeleton: raw.skeleton, rules: raw.rules, title_patterns: raw.title_patterns }, id).value;
    return { skeleton: norm.skeleton, rules: norm.rules, title_patterns: norm.title_patterns };
  } catch {
    return { skeleton: [], rules: [], title_patterns: [] };
  }
}
async function sampleTexts(repo, resolved) {
  const out = /* @__PURE__ */ new Map();
  for (const smp of resolved.samples) {
    try {
      out.set(`${smp.preset}/${smp.path}`, await readFile5(join5(repo.root, relDir(smp.preset), smp.path), "utf8"));
    } catch {
    }
  }
  return out;
}
function setList(doc, key, list) {
  doc.set(key, doc.createNode(list));
}
async function savePreset(repo, input) {
  const id = checkId(input.id);
  const lib = await loadPresetLib(repo);
  const exists = lib.all.has(id);
  if (input.create && exists) throw new PresetError("conflict", `文体预设「${id}」已存在`);
  if (!input.create && !exists) throw new PresetError("not_found", `找不到文体预设「${id}」`);
  if (id === BLANK_ID && input.extends) throw new PresetError("invalid_input", "「空白」是出厂预设，不能继承别的预设");
  const name = input.name !== void 0 ? String(input.name).trim().slice(0, 60) : void 0;
  if (input.create && !name) throw new PresetError("invalid_input", "新建文体要填名称");
  if (name !== void 0 && !name) throw new PresetError("invalid_input", "名称不能为空");
  const ext = input.extends === void 0 ? void 0 : String(input.extends || "").trim();
  if (ext) {
    checkId(ext);
    if (!lib.all.has(ext)) throw new PresetError("not_found", `要继承的文体预设「${ext}」不存在`);
    const trial = new Map(lib.all);
    trial.set(id, { ...trial.get(id) || normalizePreset({}, id).value, extends: ext });
    try {
      presetChain(id, trial);
    } catch (error) {
      throw new PresetError("extends_cycle", error.message);
    }
  }
  const patch = {};
  const problems = [];
  for (const key of ["skeleton", "rules", "title_patterns"]) {
    if (input[key] === void 0) continue;
    const norm = normalizePreset({ [key]: input[key] }, id);
    problems.push(...norm.problems);
    patch[key] = norm.value[key].map(stripEmpty);
  }
  if (input.sample_policy !== void 0) patch.sample_policy = normalizePreset({ sample_policy: input.sample_policy }, id).value.sample_policy;
  if (problems.length) throw new PresetError("invalid_input", `文体预设没有保存：${problems.join("；")}`);
  return repo.exclusive(async () => {
    const dir = join5(repo.root, relDir(id));
    const file = join5(dir, PRESET_FILE);
    if (input.create) {
      await mkdir4(join5(dir, "samples"), { recursive: true });
      await writeFile4(join5(dir, "samples", ".gitkeep"), "");
      await writeAtomic3(file, presetYaml(id, name, ext || ""));
    }
    let doc;
    try {
      doc = import_yaml4.default.parseDocument(await readFile5(file, "utf8"));
    } catch {
      doc = null;
    }
    if (!doc || doc.errors?.length || doc.contents !== null && !import_yaml4.default.isMap(doc.contents)) {
      if (!input.create) throw new PresetError("invalid_input", `${relDir(id)}/${PRESET_FILE} 不是合法的 YAML，请先手工修好再从设置页保存`);
      doc = import_yaml4.default.parseDocument(presetYaml(id, name, ext || ""));
    }
    doc.set("id", id);
    if (name !== void 0) doc.set("name", name);
    if (ext !== void 0) doc.set("extends", ext || null);
    for (const [k, v] of Object.entries(patch)) setList(doc, k, v);
    await writeAtomic3(file, doc.toString());
    if (input.baseline) {
      const b = normalizePreset({ skeleton: input.baseline.skeleton || [], rules: input.baseline.rules || [], title_patterns: input.baseline.title_patterns || [] }, id).value;
      await writeAtomic3(join5(dir, BASELINE_FILE), `# 上次「提取」生效时的机器结果，「重新提取」据此判断哪些条目被人改过。不要手改。
${import_yaml4.default.stringify({ skeleton: b.skeleton.map(stripEmpty), rules: b.rules.map(stripEmpty), title_patterns: b.title_patterns.map(stripEmpty) })}`);
    }
    const what = input.create ? `新建文体预设：${name}（${id}）` : input.baseline ? `文体预设生效：${name || lib.all.get(id).name}（${id}）· 提取结果已确认` : `更新文体预设：${name || lib.all.get(id).name}（${id}）`;
    const commit = await repo.commit([relDir(id)], what);
    return { id, commit, created: Boolean(input.create) };
  });
}
var stripEmpty = (obj) => Object.fromEntries(Object.entries(obj).filter(([k, v]) => k !== "from" && v !== "" && v !== void 0 && !(Array.isArray(v) && !v.length)));
async function removePreset(repo, id) {
  checkId(id);
  if (id === BLANK_ID) throw new PresetError("invalid_input", "「空白」是出厂预设，不能删除");
  const lib = await loadPresetLib(repo);
  if (!lib.all.has(id)) throw new PresetError("not_found", `找不到文体预设「${id}」`);
  const kids2 = [...lib.all.values()].filter((p) => p.extends === id).map((p) => `${p.name}（${p.id}）`);
  if (kids2.length) throw new PresetError("in_use", `还有文体预设继承它：${kids2.join("、")}；先改掉它们的继承再删`);
  return repo.exclusive(async () => {
    await rm3(join5(repo.root, relDir(id)), { recursive: true, force: true });
    const commit = await repo.commit([relDir(id)], `删除文体预设：${lib.all.get(id).name}（${id}）`);
    return { id, commit };
  });
}
async function addSamples(repo, id, files, { convert, signal, dedupe = false, message = "" } = {}) {
  checkId(id);
  const lib = await loadPresetLib(repo);
  const preset = lib.all.get(id);
  if (!preset) throw new PresetError("not_found", `找不到文体预设「${id}」`);
  const ready = [];
  const errors = [];
  for (const f of files) {
    if (signal?.aborted) throw new PresetError("aborted", "范文入库已中止");
    const raw = String(f.name).split(/[\\/]/).pop();
    const ext = (raw.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || "").toLowerCase();
    const stem = slugify(ext ? raw.slice(0, -(ext.length + 1)) : raw);
    if (!f.buffer?.length) {
      errors.push({ name: raw, error: "文件为空" });
      continue;
    }
    if (f.buffer.length > SAMPLE_MAX_BYTES) {
      errors.push({ name: raw, error: `超过 ${SAMPLE_MAX_BYTES} 字节` });
      continue;
    }
    try {
      if (SAMPLE_TEXT_EXTS.includes(ext)) ready.push({ raw, stem, ext: "md", md: f.buffer.toString("utf8") });
      else if (SAMPLE_CONVERT_EXTS.includes(ext)) {
        if (!convert) throw new Error("没有可用的转换器");
        const md = String(await convert(f.buffer, raw));
        if (!md.trim()) throw new Error("转换结果为空（扫描件或纯图片文档需要先 OCR）");
        ready.push({ raw, stem, ext, md, origin: f.buffer });
      } else errors.push({ name: raw, error: `不支持的格式 .${ext || "?"}（可用 ${[...SAMPLE_TEXT_EXTS, ...SAMPLE_CONVERT_EXTS].join("/")}）` });
    } catch (error) {
      errors.push({ name: raw, error: String(error?.message || error).replace(/^Error:\s*/, "").slice(0, 500) });
    }
  }
  if (signal?.aborted) throw new PresetError("aborted", "范文入库已中止");
  if (!ready.length) return { id, commit: "", added: [], errors };
  return repo.exclusive(async () => {
    const dir = join5(repo.root, relDir(id));
    await mkdir4(join5(dir, "samples"), { recursive: true });
    const added = [];
    const duplicates = [];
    const have = /* @__PURE__ */ new Map();
    if (dedupe) for (const n of (await readdir3(join5(dir, "samples")).catch(() => [])).filter((n2) => n2.endsWith(".md"))) {
      try {
        have.set(hashText(await readFile5(join5(dir, "samples", n), "utf8")), `samples/${n}`);
      } catch {
      }
    }
    for (const r of ready) {
      if (dedupe && have.has(hashText(r.md))) {
        duplicates.push({ name: r.raw, path: have.get(hashText(r.md)) });
        continue;
      }
      if (dedupe) have.set(hashText(r.md), "");
      let base = r.origin ? `${r.stem}.${r.ext}` : r.stem;
      const taken = (b) => existsSync5(join5(dir, "samples", `${b}.md`)) || r.origin && existsSync5(join5(dir, "samples", b));
      for (let i = 2; taken(base); i++) base = r.origin ? `${r.stem}-${i}.${r.ext}` : `${r.stem}-${i}`;
      const mdPath = `samples/${base}.md`;
      if (r.origin) await writeFile4(join5(dir, "samples", base), r.origin);
      await writeAtomic3(join5(dir, mdPath), r.md);
      const stats2 = sampleStats(r.md);
      await writeAtomic3(join5(dir, `${mdPath}.stats.json`), `${JSON.stringify(stats2, null, 2)}
`);
      added.push({ name: r.raw, path: mdPath, origin: r.origin ? `samples/${base}` : "", stats: stats2 });
      if (dedupe) have.set(hashText(r.md), mdPath);
    }
    if (!added.length) return { id, commit: "", added, errors, duplicates };
    const file = join5(dir, PRESET_FILE);
    const doc = import_yaml4.default.parseDocument(await readFile5(file, "utf8"));
    if (doc.errors?.length) throw new PresetError("invalid_input", `${relDir(id)}/${PRESET_FILE} 不是合法的 YAML，范文没有入库`);
    const nowSamples = normalizePreset({ samples: doc.toJS()?.samples || [] }, id).value.samples;
    const samples = [...nowSamples, ...added.map((a) => a.path).filter((p) => !nowSamples.includes(p))].slice(0, LIMITS2.samples);
    setList(doc, "samples", samples);
    const stats = [];
    for (const p of samples) {
      try {
        stats.push(JSON.parse(await readFile5(join5(dir, `${p}.stats.json`), "utf8")));
      } catch {
        try {
          stats.push(sampleStats(await readFile5(join5(dir, p), "utf8")));
        } catch {
        }
      }
    }
    if (!import_yaml4.default.isMap(doc.get("style"))) doc.set("style", doc.createNode({ params_ref: "", measured: {} }));
    doc.setIn(["style", "measured"], doc.createNode(aggregateMeasured(stats)));
    await writeAtomic3(file, doc.toString());
    const names = added.map((a) => a.origin ? `${a.origin.replace(/^samples\//, "")}（含 .md）` : a.path.replace(/^samples\//, "")).join("、");
    const commit = await repo.commit([relDir(id)], `${message || "文体预设范文"}：${preset.name}（${id}）← ${names}`.slice(0, 500));
    return { id, commit, added, errors, duplicates };
  });
}
async function extractChunks(repo, id, resolved) {
  const own = resolved.samples.filter((s2) => s2.preset === id);
  const chunks = [];
  const skipped = [];
  for (const smp of own) {
    let text2;
    try {
      text2 = await readFile5(join5(repo.root, relDir(id), smp.path), "utf8");
    } catch {
      skipped.push({ sample: smp.path, reason: "文件缺失" });
      continue;
    }
    const lines = paragraphs(text2).map((p) => ({ line: `${p.heading ? "[标题]" : `[${p.n}]`} ${p.text}`, h1: /^#\s/.test(p.text) || outlineLevel(p.text.split("\n")[0]) === 1 }));
    const sections = [];
    for (const l of lines) {
      if (l.h1 || !sections.length) sections.push([]);
      sections.at(-1).push(l.line);
    }
    const parts = [];
    let cur = "";
    for (const sec of sections) {
      let t = sec.join("\n\n");
      if (t.length > EXTRACT_CHUNK_CHARS) {
        skipped.push({ sample: smp.path, reason: `「${sec[0].slice(0, 30)}」一节超过 ${EXTRACT_CHUNK_CHARS} 字，后半未参与提取` });
        t = t.slice(0, EXTRACT_CHUNK_CHARS);
      }
      if (cur && cur.length + t.length + 2 > EXTRACT_CHUNK_CHARS) {
        parts.push(cur);
        cur = "";
      }
      cur = cur ? `${cur}

${t}` : t;
    }
    if (cur) parts.push(cur);
    parts.forEach((t, i) => {
      if (chunks.length >= EXTRACT_MAX_CHUNKS) {
        skipped.push({ sample: smp.path, reason: `超过一次提取最多 ${EXTRACT_MAX_CHUNKS} 块，第 ${i + 1}/${parts.length} 块未参与提取` });
        return;
      }
      chunks.push({ sample: smp.path, part: i + 1, parts: parts.length, text: t, chars: t.length });
    });
  }
  return { chunks, skipped };
}

// src/server/sources.mjs
var import_yaml5 = __toESM(require_dist(), 1);
import { readFile as readFile6, writeFile as writeFile5, rename as rename4, mkdir as mkdir5, readdir as readdir4, stat as stat3, chmod } from "node:fs/promises";
import { existsSync as existsSync6 } from "node:fs";
import { join as join6 } from "node:path";

// src/server/zzk.mjs
var ZZK_READ_TOOLS = Object.freeze(["list_knowledge_bases", "search_knowledge", "grep_chunks", "list_documents", "read_document", "wiki_search", "wiki_read_page", "wiki_index"]);
var ZZK_TIMEOUT_MS = 1e5;
var PREFETCH_TIMEOUT_MS = 2e4;
var PROTOCOL = "2025-03-26";
var WRITE_WORDS = Object.freeze(["add", "create", "new", "insert", "update", "upsert", "delete", "remove", "del", "drop", "destroy", "write", "put", "post", "set", "edit", "modify", "patch", "exec", "execute", "run", "shell", "command", "cmd", "eval", "upload", "import", "ingest", "send", "move", "rename", "copy", "kill", "clear", "reset", "purge", "truncate", "save", "publish", "commit", "push", "deploy", "install", "uninstall", "chat", "ask", "generate", "append", "replace", "sync", "start", "stop", "restart", "enable", "disable", "grant", "revoke", "approve", "reject", "merge", "submit", "archive", "restore", "trigger", "invoke", "call", "email", "mail", "pay", "transfer", "login", "logout"]);
var READ_WORDS = Object.freeze(["search", "query", "retrieve", "retrieval", "find", "lookup", "list", "get", "read", "fetch", "grep", "recall", "match", "similar", "semantic", "knowledge", "rag", "browse", "view", "show", "describe", "count", "stat", "stats", "info"]);
var QUERY_PARAM_NAMES = ["query", "q", "question", "text", "keyword", "keywords", "search", "query_text", "search_query", "input", "prompt"];
var LIMIT_PARAM_NAMES = ["limit", "top_k", "topk", "k", "size", "page_size", "pagesize", "max_results", "maxresults", "count", "n", "num_results"];
function toolWords(name) {
  return String(name || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
function classifyTool(tool) {
  const name = String(tool?.name || "");
  const words = toolWords(name);
  const bad = words.find((w) => WRITE_WORDS.includes(w));
  if (bad) return { readonly: false, reason: `名称含「${bad}」，疑似写入 / 执行 / 问答类工具，已拦截` };
  const a = tool?.annotations && typeof tool.annotations === "object" ? tool.annotations : {};
  if (a.destructiveHint === true) return { readonly: false, reason: "端点标注为破坏性工具（destructiveHint），已拦截" };
  if (a.readOnlyHint === false) return { readonly: false, reason: "端点标注为非只读工具（readOnlyHint: false），已拦截" };
  if (a.readOnlyHint === true) return { readonly: true, reason: "" };
  if (words.some((w) => READ_WORDS.includes(w))) return { readonly: true, reason: "" };
  return { readonly: false, reason: "无法确认是只读检索工具（名称不含 search / query / retrieve / list / read 等，端点也没有标注 readOnlyHint），已拦截" };
}
function toolParams(tool) {
  const schema = tool?.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : {};
  const props = schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties) ? schema.properties : {};
  const req = Array.isArray(schema.required) ? schema.required.map(String) : [];
  return Object.entries(props).slice(0, 30).map(([name, p]) => ({
    name: name.slice(0, 64),
    type: String(Array.isArray(p?.type) ? p.type.join("|") : p?.type || "any").slice(0, 40),
    required: req.includes(name),
    description: String(p?.description || "").replace(/\s+/g, " ").slice(0, 200)
  }));
}
function guessParams(params) {
  const str7 = params.filter((p) => /string|any/.test(p.type));
  const q = QUERY_PARAM_NAMES.map((n) => str7.find((p) => p.name.toLowerCase() === n)).find(Boolean) || str7.find((p) => p.required) || str7[0];
  const num2 = params.filter((p) => /integer|number/.test(p.type));
  const l = LIMIT_PARAM_NAMES.map((n) => num2.find((p) => p.name.toLowerCase() === n)).find(Boolean);
  return { query_param: q?.name || "", limit_param: l?.name || "" };
}
function assertReadOnlyTool(name) {
  if (!ZZK_READ_TOOLS.includes(name)) throw new DeskError("forbidden_tool", `MCP 知识库工具「${String(name).slice(0, 60)}」不在只读白名单内，已拒绝（写作台对 MCP 知识库只读，只能用 ${ZZK_READ_TOOLS.join("、")}）`);
}
function httpError(status) {
  if (status === 401 || status === 403) return new DeskError("zzk_auth", `MCP 知识库鉴权失败（HTTP ${status}）：令牌无效、过期或没有权限，请到设置页「数据源」重新填写令牌`);
  if (status === 404) return new DeskError("zzk_not_found", "MCP 知识库端点不存在（HTTP 404），请核对端点地址");
  if (status === 429) return new DeskError("zzk_busy", "MCP 知识库请求过于频繁（HTTP 429），稍后再试");
  return new DeskError("zzk_http", `MCP 知识库返回 HTTP ${status}，请稍后再试或检查端点`);
}
function netError(error, ms, timedOut) {
  if (timedOut) return new DeskError("zzk_timeout", `MCP 知识库 ${Math.round(ms / 1e3)} 秒内没有响应，已放弃`);
  if (error?.name === "AbortError") return new DeskError("zzk_aborted", "MCP 知识库请求已中止");
  const code = error?.cause?.code || error?.code || "";
  const why2 = { ENOTFOUND: "域名解析失败", ECONNREFUSED: "连接被拒绝", ECONNRESET: "连接被重置", ETIMEDOUT: "连接超时", CERT_HAS_EXPIRED: "证书已过期", UND_ERR_CONNECT_TIMEOUT: "连接超时" }[code] || "网络不通或地址不对";
  return new DeskError("zzk_network", `连不上 MCP 知识库（${why2}${code ? `，${code}` : ""}）`);
}
function parseRpcBody(text2, contentType, id) {
  if (/event-stream/i.test(contentType || "")) {
    const msgs = [];
    for (const block of String(text2).split(/\n\n+/)) {
      const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (data) {
        try {
          msgs.push(JSON.parse(data));
        } catch {
        }
      }
    }
    return msgs.find((m) => m?.id === id) || msgs.at(-1) || null;
  }
  try {
    return JSON.parse(text2);
  } catch {
    return null;
  }
}
var McpReadClient = class {
  /** @param {{url: string, token: string, fetch?: typeof fetch, timeoutMs?: number}} opts */
  constructor({ url, token, fetch: fetchImpl = globalThis.fetch, timeoutMs = ZZK_TIMEOUT_MS }) {
    this.url = url;
    this.auth = () => token ? { authorization: `Bearer ${token}` } : {};
    this.redact = (s2) => token ? String(s2).split(token).join("***") : String(s2);
    this.fetch = fetchImpl;
    this.timeoutMs = Math.min(timeoutMs, ZZK_TIMEOUT_MS);
    this.session = "";
    this.ready = null;
    this.seq = 0;
  }
  async post(body, { signal, timeoutMs = this.timeoutMs } = {}) {
    const ms = Math.min(timeoutMs, ZZK_TIMEOUT_MS);
    const timer = new AbortController();
    const t = setTimeout(() => timer.abort(), ms);
    const sig = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal;
    let res;
    try {
      res = await this.fetch(this.url, { method: "POST", signal: sig, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROTOCOL, ...this.session ? { "mcp-session-id": this.session } : {}, ...this.auth() }, body: JSON.stringify(body) });
      const sid = res.headers?.get?.("mcp-session-id");
      if (sid) this.session = sid;
      if (!res.ok && res.status !== 202) throw httpError(res.status);
      if (body.id === void 0) return null;
      const text2 = await res.text();
      const msg = parseRpcBody(text2, res.headers?.get?.("content-type"), body.id);
      if (!msg) throw new DeskError("zzk_protocol", "MCP 知识库返回的内容无法解析（不是 MCP 响应）");
      if (msg.error) throw new DeskError("zzk_error", `MCP 知识库返回错误：${this.redact(msg.error.message || msg.error.code || "未知错误").slice(0, 300)}`);
      return msg.result;
    } catch (error) {
      if (error instanceof DeskError) throw error;
      throw netError(error, ms, timer.signal.aborted && !signal?.aborted);
    } finally {
      clearTimeout(t);
    }
  }
  /** initialize + notifications/initialized，一个客户端只握手一次（失败下次重来）。 */
  init(opts) {
    if (!this.ready) this.ready = (async () => {
      await this.post({ jsonrpc: "2.0", id: ++this.seq, method: "initialize", params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "gongwen-desk", version: "0.10.0" } } }, opts);
      await this.post({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }, opts);
    })().catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }
  /** 工具名闸门（发任何请求之前）：weknora 接法只认 ZZK_READ_TOOLS；GenericMcpClient 覆盖为「只认绑定的那一个」。 */
  assertTool(name) {
    assertReadOnlyTool(name);
  }
  /** 调用前的额外确认（GenericMcpClient：tools/list 核对绑定的工具）；weknora 接法不需要。 */
  async beforeCall() {
  }
  /**
   * #59 tools/list（协议元数据，不是工具调用）：返回端点声明的全部工具（最多翻 5 页、200 个）。
   * 只用于探测与核对绑定，不经 assertTool。
   */
  async listTools(opts = {}) {
    await this.init(opts);
    const tools = [];
    let cursor;
    for (let page = 0; page < 5 && tools.length < 200; page++) {
      const r = await this.post({ jsonrpc: "2.0", id: ++this.seq, method: "tools/list", params: cursor ? { cursor } : {} }, opts);
      for (const t of Array.isArray(r?.tools) ? r.tools : []) if (t && typeof t.name === "string") tools.push(t);
      cursor = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : void 0;
      if (!cursor) break;
    }
    return tools.slice(0, 200);
  }
  /** 只读工具调用。闸门外的名字在任何网络请求之前抛 forbidden_tool。返回 MCP result（content / structuredContent）。 */
  async callTool(name, args = {}, opts = {}) {
    this.assertTool(name);
    await this.init(opts);
    await this.beforeCall(name, opts);
    const result = await this.post({ jsonrpc: "2.0", id: ++this.seq, method: "tools/call", params: { name, arguments: args } }, opts);
    if (result?.isError) throw new DeskError("zzk_tool", `MCP 知识库工具 ${name} 报错：${this.redact(result.content?.[0]?.text || "未知错误").slice(0, 300)}`);
    return result;
  }
  // ---------- 八个只读工具的封装 ----------
  async listKnowledgeBases(opts) {
    const r = await this.callTool("list_knowledge_bases", {}, opts);
    const list = r?.structuredContent?.knowledge_bases || parseJsonText(r)?.knowledge_bases || [];
    return list.map((k) => ({ id: String(k.id || ""), name: String(k.name || "") }));
  }
  /** mode：hybrid / semantic / keyword（§7.3）。 */
  async searchKnowledge(query, { mode = "hybrid", limit = 6, ...opts } = {}) {
    if (!ZZK_MODES.includes(mode)) throw new DeskError("invalid_input", `MCP 知识库检索模式只能是 ${ZZK_MODES.join(" / ")}`);
    const r = await this.callTool("search_knowledge", { query, mode, limit }, opts);
    return chunkEntries(r, query, r?.structuredContent?.mode || mode);
  }
  async grepChunks(query, { limit = 6, ...opts } = {}) {
    const r = await this.callTool("grep_chunks", { query, limit }, opts);
    return chunkEntries(r, query, "grep");
  }
  listDocuments(knowledgeBaseId, { keyword, page = 1, pageSize = 20, ...opts } = {}) {
    return this.callTool("list_documents", { knowledge_base_id: knowledgeBaseId, page, page_size: pageSize, ...keyword ? { keyword } : {} }, opts);
  }
  readDocument(knowledgeId, { query, offset = 0, limit = 20, ...opts } = {}) {
    return this.callTool("read_document", { knowledge_id: knowledgeId, offset, limit, ...query ? { query } : {} }, opts);
  }
  async wikiSearch(query, { limit = 3, regex, ...opts } = {}) {
    const r = await this.callTool("wiki_search", { query, limit, ...typeof regex === "boolean" ? { regex } : {} }, opts);
    return wikiEntries(r, query);
  }
  wikiReadPage(slug, opts) {
    return this.callTool("wiki_read_page", { slug }, opts);
  }
  wikiIndex(knowledgeBaseId, { limit = 50, ...opts } = {}) {
    return this.callTool("wiki_index", { knowledge_base_id: knowledgeBaseId, limit }, opts);
  }
};
function parseJsonText(r) {
  try {
    return JSON.parse(r?.content?.[0]?.text || "");
  } catch {
    return null;
  }
}
var decode = (s2) => String(s2).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function chunkEntries(r, query, mode) {
  let results = r?.structuredContent?.results;
  if (!Array.isArray(results)) {
    results = [];
    for (const m of String(r?.content?.[0]?.text || "").matchAll(/<chunk([^>]*)>([\s\S]*?)<\/chunk>/g)) {
      const attr = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], decode(a[2])]));
      const content = m[2].match(/<content>([\s\S]*?)<\/content>/)?.[1] || m[2].match(/<match_snippet>([\s\S]*?)<\/match_snippet>/)?.[1] || "";
      results.push({ ...attr, chunk_index: Number(attr.chunk_index), score: Number(attr.score), content: decode(content) });
    }
  }
  const terms = String(query).split(/\s+/).filter(Boolean);
  return results.map((x) => ({
    title: String(x.knowledge_title || x.knowledge_id || "（无标题）"),
    locator: Number.isFinite(Number(x.chunk_index)) ? `第 ${Number(x.chunk_index) + 1} 块` : "",
    quote: snippetAround(String(x.content || x.match_snippet || "").replace(/^# Summary\s*/, ""), terms, SNIPPET_MAX),
    score: Number(x.score) || 0,
    mode,
    knowledge_id: String(x.knowledge_id || ""),
    chunk_id: String(x.chunk_id || "")
  }));
}
function wikiEntries(r, query) {
  const text2 = String(r?.structuredContent?.content || r?.content?.[0]?.text || "");
  const out = [];
  for (const m of text2.matchAll(/<page>([\s\S]*?)<\/page>/g)) {
    const link = decode(m[1].match(/<link>([\s\S]*?)<\/link>/)?.[1] || "");
    const [slug, label2] = link.replace(/^\[\[|\]\]$/g, "").split("|");
    const summary = decode(m[1].match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || m[1].match(/<match_snippet>([\s\S]*?)<\/match_snippet>/)?.[1] || "");
    if (!slug) continue;
    out.push({ title: label2 || slug, locator: `wiki:${slug}`, quote: snippetAround(summary, String(query).split(/[\s|]+/), SNIPPET_MAX), score: 0, mode: "wiki" });
  }
  return out;
}
var GenericMcpClient = class extends McpReadClient {
  constructor({ toolName = "", queryParam = "query", limitParam = "", extraArgs = {}, ...rest }) {
    super(rest);
    this.toolName = String(toolName || "");
    this.queryParam = String(queryParam || "query");
    this.limitParam = String(limitParam || "");
    this.extraArgs = extraArgs && typeof extraArgs === "object" && !Array.isArray(extraArgs) ? extraArgs : {};
    this.bound = null;
  }
  assertTool(name) {
    if (!this.toolName) throw new DeskError("forbidden_tool", "MCP 数据源还没有绑定检索工具：先探测工具，再选一个只读检索工具保存");
    if (name !== this.toolName) throw new DeskError("forbidden_tool", `MCP 工具「${String(name).slice(0, 60)}」不是这个数据源绑定的检索工具（${this.toolName}），已拒绝`);
    const c = classifyTool({ name });
    if (!c.readonly && toolWords(name).some((w) => WRITE_WORDS.includes(w))) throw new DeskError("forbidden_tool", `MCP 工具「${String(name).slice(0, 60)}」${c.reason}`);
  }
  async beforeCall(name, opts) {
    if (!this.bound) this.bound = (async () => {
      const tools = await this.listTools(opts);
      const tool = tools.find((t) => t.name === name);
      if (!tool) throw new DeskError("forbidden_tool", `端点上没有工具「${name.slice(0, 60)}」（tools/list 里找不到），请重新探测后再绑定`);
      const c = classifyTool(tool);
      if (!c.readonly) throw new DeskError("forbidden_tool", `MCP 工具「${name.slice(0, 60)}」${c.reason}`);
      return tool;
    })().catch((error) => {
      this.bound = null;
      throw error;
    });
    return this.bound;
  }
  /** 按绑定的工具与参数模板检索：{...extra_args, [query_param]: query, [limit_param]: limit} → 标准资料条目。 */
  async search(query, { limit = 6, ...opts } = {}) {
    const args = { ...this.extraArgs, [this.queryParam]: query, ...this.limitParam ? { [this.limitParam]: limit } : {} };
    const r = await this.callTool(this.toolName, args, opts);
    return genericEntries(r, query, this.toolName).slice(0, limit);
  }
};
async function discoverTools(client, opts = {}) {
  const tools = await client.listTools(opts);
  const out = tools.map((t) => {
    const c = classifyTool(t);
    const params = toolParams(t);
    const g = guessParams(params);
    return {
      name: String(t.name).slice(0, 128),
      description: String(t.description || "").replace(/\s+/g, " ").slice(0, 300),
      readonly: c.readonly,
      ...c.reason ? { reason: c.reason } : {},
      params,
      ...g.query_param ? { query_param: g.query_param } : {},
      ...g.limit_param ? { limit_param: g.limit_param } : {}
    };
  });
  const pick = out.filter((t) => t.readonly && t.query_param);
  const best = pick.find((t) => toolWords(t.name).some((w) => ["search", "retrieve", "retrieval", "query"].includes(w))) || pick[0];
  const names = new Set(out.map((t) => t.name));
  return {
    tools: out,
    ...best ? { suggested: { tool_name: best.name, query_param: best.query_param, limit_param: best.limit_param || "" } } : {},
    preset_hint: ["search_knowledge", "list_knowledge_bases"].every((n) => names.has(n)) ? "weknora" : "generic"
  };
}
var TITLE_KEYS = ["title", "name", "document_name", "doc_name", "document_title", "knowledge_title", "filename", "file_name", "source", "path", "url", "id"];
var CONTENT_KEYS = ["content", "text", "snippet", "chunk", "page_content", "pageContent", "body", "summary", "match_snippet", "value", "document"];
var SCORE_KEYS = ["score", "similarity", "relevance", "relevance_score"];
var LIST_KEYS = ["results", "items", "documents", "chunks", "records", "hits", "matches", "list", "data"];
function findList(v, depth = 0) {
  if (Array.isArray(v)) return v;
  if (!v || typeof v !== "object" || depth > 2) return null;
  for (const k of LIST_KEYS) if (Object.prototype.hasOwnProperty.call(v, k)) {
    const got = findList(v[k], depth + 1);
    if (got) return got;
  }
  for (const val of Object.values(v)) if (Array.isArray(val)) return val;
  return null;
}
var firstStr = (o, keys) => {
  for (const k of keys) {
    const x = o?.[k];
    if (typeof x === "string" && x.trim()) return x;
    if (typeof x === "number") return String(x);
  }
  return "";
};
function genericEntries(r, query, toolName = "") {
  const terms = String(query).split(/\s+/).filter(Boolean);
  const texts = (Array.isArray(r?.content) ? r.content : []).filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text);
  let list = r?.structuredContent ? findList(r.structuredContent) : null;
  if (!list) for (const t of texts) {
    try {
      list = findList(JSON.parse(t));
      if (list) break;
    } catch {
    }
  }
  if (!list && texts.some((t) => /<chunk[\s>]/.test(t))) return chunkEntries({ content: [{ type: "text", text: texts.join("\n") }] }, query, "mcp");
  if (!list) list = texts.filter((t) => t.trim());
  const out = [];
  list.forEach((x, i) => {
    const o = typeof x === "string" ? { content: x } : x && typeof x === "object" ? x : null;
    if (!o) return;
    let content = firstStr(o, CONTENT_KEYS);
    if (!content && o.segment && typeof o.segment === "object") content = firstStr(o.segment, CONTENT_KEYS);
    if (!content) return;
    const title = firstStr(o, TITLE_KEYS) || `${toolName || "检索"}结果`;
    const idx = Number(o.chunk_index ?? o.position ?? o.index);
    const page = Number(o.page ?? o.page_number);
    const score = Number(SCORE_KEYS.map((k) => o[k]).find((v) => v !== void 0));
    out.push({ title: title.slice(0, 300), locator: Number.isFinite(page) && page > 0 ? `第 ${page} 页` : Number.isFinite(idx) && o.chunk_index !== void 0 ? `第 ${idx + 1} 块` : `第 ${i + 1} 条`, quote: snippetAround(content, terms, SNIPPET_MAX), score: Number.isFinite(score) ? score : 0, mode: "mcp" });
  });
  return out;
}

// src/server/sources.mjs
var MATERIALS_DEADLINE_MS = 25e3;
var SOURCES_UNREADABLE = "本稿 sources.yaml 无法解析，本次未记录来源";
function humanError(error, fallback, log) {
  if (error instanceof DeskError) return String(error.message).replace(/^[a-z_]+: /, "");
  try {
    log?.warn?.(`${fallback}：${String(error?.message || error).slice(0, 500)}`);
  } catch {
  }
  return fallback;
}
var SECRETS_FILE = "source-secrets.json";
var DOC_TEXT_EXT = /\.(md|markdown|txt|csv)$/i;
var DOC_TEXT_MAX = 1024 * 1024;
async function writeAtomic4(file, content, mode) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile5(tmp, content, { encoding: "utf8", ...mode ? { mode } : {} });
  if (mode) await chmod(tmp, mode);
  await rename4(tmp, file);
}
var errMsg = (e) => String(e?.message || e).replace(/^[a-z_]+: /, "");
var HEADER2 = [
  "# 公文写作台 · 数据源登记（设计文档 §7.1）",
  "# 顺序即优先级。由设置页「数据源」维护，也可以手改；保存时只改各项的已知字段（见 docs/CONTRACTS.md「知识底座」），其他键原样保留。",
  "# exclude：排除规则（通配 ** / * / ?；本地文件库按相对根目录的路径、MCP / HTTP 知识库按命中标题匹配）。不写这个键＝用建议值；写成 [] ＝不排除。",
  "# type：folder-of-doc 本稿资料 | fts 本地文件库（本机全文索引，include 可含 docx/xlsx/pptx/pdf 等）| mcp MCP 知识库（mcp_preset: weknora 或 generic）",
  "#       | http-kb HTTP 知识库（provider: dify / ragflow / fastgpt / custom）| preset-samples 范文 | host-tool 联网（本期只登记不启用）",
  "# 令牌与 API Key 不在这里：只存在插件私有目录，界面只显示「已配置」；通用 REST 的请求头里用 {{api_key}} 占位。",
  ""
].join("\n");
async function loadSources(repo) {
  await repo.ensure();
  const file = join6(repo.root, SOURCES_FILE);
  if (!existsSync6(file)) return { ...normalizeSources(void 0), path: file, exists: false };
  let raw;
  try {
    raw = import_yaml5.default.parse(await readFile6(file, "utf8"));
  } catch (error) {
    return { ...normalizeSources(void 0), problems: [`sources.yaml 解析失败（${errMsg(error).slice(0, 200)}），已按出厂登记读取`], path: file, exists: true };
  }
  return { ...normalizeSources(raw), path: file, exists: true };
}
async function saveSources(repo, rows) {
  const problems = checkSourceRows(rows);
  if (problems.length) throw new DeskError("invalid_input", `数据源没有保存：${problems.join("；")}`);
  await repo.ensure();
  return repo.exclusive(async () => {
    const file = join6(repo.root, SOURCES_FILE);
    let old = [];
    if (existsSync6(file)) {
      try {
        const v = import_yaml5.default.parse(await readFile6(file, "utf8"));
        if (Array.isArray(v)) old = v;
      } catch {
      }
    }
    const byId = new Map(old.filter((x) => x && typeof x === "object" && !Array.isArray(x) && typeof x.id === "string").map((x) => [x.id, x]));
    const list = rows.map((r) => {
      const keep = { ...byId.get(r.id) || {} };
      delete keep.always;
      delete keep.default;
      const item = { ...keep, id: r.id, type: r.type, name: String(r.name).trim(), enabled: r.type === "folder-of-doc" ? true : Boolean(r.enabled) };
      if (r.type === "fts") {
        item.roots = (r.roots || []).map((s2) => String(s2).trim()).filter(Boolean);
        item.include = (r.include || []).map((s2) => String(s2).trim()).filter(Boolean);
        if (!item.include.length) item.include = [...DEFAULT_INCLUDE];
      }
      if (r.type === "mcp") {
        item.url = String(r.url || "").trim();
        item.mode = r.mode || "hybrid";
        item.wiki = r.wiki !== false;
        if (r.mcp_preset !== void 0) {
          const f = mcpFields(r);
          for (const k of MCP_GENERIC_KEYS) delete item[k];
          if (f.mcp_preset === "generic") Object.assign(item, { mcp_preset: "generic", tool_name: f.tool_name, query_param: f.query_param, ...f.limit_param ? { limit_param: f.limit_param } : {}, ...Object.keys(f.extra_args).length ? { extra_args: f.extra_args } : {} });
        }
      }
      if (r.type === "http-kb") {
        const f = httpKbFields({ ...keep, ...r });
        delete item.dataset_id;
        for (const k of HTTP_KEYS) if (f[k] !== void 0 && (HTTP_BASE_KEYS.includes(k) || r[k] !== void 0 || keep[k] !== void 0)) item[k] = f[k];
      }
      if (EXCLUDE_TYPES.includes(r.type) && Array.isArray(r.exclude)) item.exclude = excludeList(r.exclude, r.type);
      return item;
    });
    await writeAtomic4(file, HEADER2 + import_yaml5.default.stringify(list));
    const commit = await repo.commit([SOURCES_FILE], "更新数据源配置");
    return { commit, ...normalizeSources(list), path: file, exists: true };
  });
}
var MCP_GENERIC_KEYS = ["mcp_preset", "tool_name", "query_param", "limit_param", "extra_args"];
var HTTP_BASE_KEYS = ["provider", "url", "dataset_ids", "top_k"];
var HTTP_KEYS = ["provider", "url", "dataset_ids", "top_k", "method", "headers", "body_template", "result_path", "title_field", "content_field", "score_field"];
async function addExcludeRule(repo, id, plan) {
  await repo.ensure();
  return repo.exclusive(async () => {
    const file = join6(repo.root, SOURCES_FILE);
    let raw;
    if (existsSync6(file)) {
      try {
        raw = import_yaml5.default.parse(await readFile6(file, "utf8"));
      } catch {
        raw = void 0;
      }
    }
    const loaded = { ...normalizeSources(Array.isArray(raw) ? raw : void 0), path: file, exists: existsSync6(file) };
    const src = loaded.sources.find((s2) => s2.id === id);
    if (!src) throw new DeskError("not_found", `数据源「${id}」没有登记`);
    if (!EXCLUDE_TYPES.includes(src.type)) throw new DeskError("invalid_input", `「${src.name}」不是本地文件库、MCP 知识库或 HTTP 知识库，没有排除规则`);
    const { rule, already } = plan(src);
    if (already) return { loaded, rule: already, added: false, commit: "" };
    if (!rule) throw new DeskError("invalid_input", "没有给出要排除的文件");
    if (src.exclude.length >= LIMITS.exclude) throw new DeskError("invalid_input", `「${src.name}」的排除规则已有 ${LIMITS.exclude} 条（上限），先在设置页删掉几条`);
    const exclude = excludeList([...src.exclude, rule], src.type);
    let list;
    const at = Array.isArray(raw) ? raw.findIndex((x) => x && typeof x === "object" && !Array.isArray(x) && x.id === id) : -1;
    if (at >= 0) {
      list = raw.slice();
      list[at] = { ...raw[at], exclude };
    } else list = loaded.sources.map((s2) => {
      if (s2.id === id) return { ...s2, exclude };
      const { exclude: _drop, ...rest } = s2;
      return rest;
    });
    await writeAtomic4(file, HEADER2 + import_yaml5.default.stringify(list));
    const commit = await repo.commit([SOURCES_FILE], "更新数据源配置");
    return { loaded: { ...normalizeSources(list), path: file, exists: true }, rule, added: true, commit };
  });
}
var SecretStore = class {
  constructor(dataDir) {
    this.file = dataDir ? join6(dataDir, SECRETS_FILE) : "";
  }
  async all() {
    if (!this.file) return {};
    try {
      const v = JSON.parse(await readFile6(this.file, "utf8"));
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  }
  async get(id) {
    const v = (await this.all())[id];
    return typeof v === "string" ? v : "";
  }
  async has(id) {
    return Boolean(await this.get(id));
  }
  async set(id, token) {
    if (!this.file) throw new DeskError("unavailable", "插件没有私有数据目录，令牌无处保存");
    const all = await this.all();
    if (token) all[id] = token;
    else delete all[id];
    await mkdir5(join6(this.file, ".."), { recursive: true });
    await writeAtomic4(this.file, JSON.stringify(all), 384);
  }
  /** 只保留仍登记着的数据源的令牌（删掉的数据源，令牌一并删）。 */
  async prune(ids) {
    if (!this.file) return;
    const all = await this.all();
    let changed = false;
    for (const k of Object.keys(all)) if (!ids.includes(k)) {
      delete all[k];
      changed = true;
    }
    if (changed) await writeAtomic4(this.file, JSON.stringify(all), 384);
  }
};
async function recordDocSources(repo, id, entries, { validate = (r) => r, now = () => (/* @__PURE__ */ new Date()).toISOString() } = {}) {
  if (!entries.length) return { added: 0, commit: "" };
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    const file = join6(repo.dirOf(id), "sources.yaml");
    let existing = [];
    if (existsSync6(file)) {
      let v;
      try {
        v = import_yaml5.default.parse(await readFile6(file, "utf8"));
      } catch {
        return { added: 0, commit: "", problem: SOURCES_UNREADABLE };
      }
      if (v === null || v === void 0) v = [];
      if (!Array.isArray(v)) return { added: 0, commit: "", problem: SOURCES_UNREADABLE };
      existing = v;
    }
    const { list, added } = mergeRecords(existing, entries, now());
    if (!added.length) return { added: 0, commit: "" };
    added.forEach(validate);
    await writeAtomic4(file, import_yaml5.default.stringify(list));
    const commit = await repo.commit([repo.relOf(id)], `来源清单：${meta.title || id} +${added.length} 条`);
    return { added: added.length, commit };
  });
}
function filterExcluded(entries, exclude = []) {
  if (!exclude.length) return { list: entries, excluded: 0 };
  const list = entries.filter((e) => !excludedBy(e.title || e.path || "", exclude));
  return { list, excluded: entries.length - list.length };
}
async function docFiles(dir) {
  const out = [];
  for (const sub of ["origin", "assets"]) {
    let names = [];
    try {
      names = await readdir4(join6(dir, sub));
    } catch {
      continue;
    }
    for (const n of names.sort()) if (!n.startsWith(".")) out.push(`${sub}/${n}`);
  }
  return out;
}
async function searchDocFolder(repo, docId, terms, limit = MATERIAL_PICK.doc) {
  const dir = repo.dirOf(docId);
  const files = await docFiles(dir);
  const hits = [];
  for (const rel of files.filter((f) => DOC_TEXT_EXT.test(f))) {
    let text2;
    try {
      if ((await stat3(join6(dir, rel))).size > DOC_TEXT_MAX) continue;
      text2 = await readFile6(join6(dir, rel), "utf8");
    } catch {
      continue;
    }
    text2.split("\n").forEach((ln, i) => {
      const low = ln.toLowerCase();
      const matched = terms.filter((t) => low.includes(t.toLowerCase()));
      if (matched.length) hits.push({ rel, line: i + 1, text: ln, matched });
    });
  }
  hits.sort((a, b) => b.matched.length - a.matched.length || a.rel.localeCompare(b.rel) || a.line - b.line);
  return { files, entries: hits.slice(0, limit).map((h) => ({ path: h.rel, locator: `第 ${h.line} 行`, quote: snippetAround(h.text, h.matched, SNIPPET_MAX), mode: "grep" })) };
}
async function gatherMaterials({ repo, docId, sources, queryText, indexFor, zzkFor, httpFor, signal, deadlineMs = MATERIALS_DEADLINE_MS, prefetchMs = PREFETCH_TIMEOUT_MS, log }) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), deadlineMs);
  const sig = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  const timedOut = `检索超时（资料检索总时限 ${Math.round(deadlineMs / 1e3)} 秒已用完）`;
  try {
    return await gatherAll();
  } finally {
    clearTimeout(timer);
  }
  async function gatherAll() {
    const terms = extractTerms(queryText);
    const short = String(queryText || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const termLabel = terms.slice(0, 6).join(" ");
    const blocks = [];
    for (const src of sources) {
      if (!src.enabled || !SEARCH_TYPES.includes(src.type)) continue;
      const type = RECORD_TYPE[src.type];
      const block = { id: `materials:${src.id}`, name: src.name, sourceId: src.id, sourceType: src.type, status: "ok", reason: "", query: termLabel, mode: "", entries: [] };
      blocks.push(block);
      const tag = (e) => ({ ...e, type, source_id: src.id });
      try {
        if (src.type === "folder-of-doc") {
          const r = await searchDocFolder(repo, docId, terms);
          block.mode = "逐行匹配";
          block.catalog = r.files;
          block.entries = r.entries.map(tag);
          if (!r.files.length) {
            block.status = "empty";
            block.reason = "本稿 origin/、assets/ 下没有资料文件";
          }
        } else if (src.type === "fts") {
          const index = indexFor(src);
          if (!index) throw new DeskError("unavailable", "插件没有私有数据目录，本地文件库无法建索引");
          const st = await index.status();
          if (!st.files) throw new DeskError("unavailable", "本地文件库还没有建索引（到设置页「数据源」点「重建索引」）");
          if (!terms.length) {
            block.status = "empty";
            block.reason = "没有可用的检索词";
            continue;
          }
          const r = await index.search(terms, { limit: MATERIAL_PICK.local, exclude: src.exclude || [] });
          block.mode = { fts: "FTS5 trigram", like: "LIKE（两字词）", "fts+like": "FTS5 trigram + LIKE（两字词）" }[r.mode];
          block.entries = r.hits.map((h) => tag({ path: h.path, locator: `第 ${h.line} 行${h.para ? `（第 ${h.para} 段）` : ""}`, heading: h.heading, quote: h.snippet, mode: r.mode }));
          if (r.excluded) block.reason = block.entries.length ? `按排除规则略去 ${r.excluded} 条` : `按「${termLabel}」检索命中的 ${r.excluded} 条都被排除规则略去`;
        } else if (src.type === "mcp") {
          if (deadline.signal.aborted) throw new DeskError("zzk_timeout", timedOut);
          const client = await zzkFor(src);
          if (!short) {
            block.status = "empty";
            block.reason = "没有可用的检索词";
            continue;
          }
          block.query = short;
          const opts = { signal: sig, timeoutMs: prefetchMs };
          const exclude = src.exclude || [];
          if (src.mcp_preset === "generic") {
            block.mode = `MCP 工具 ${src.tool_name}`;
            const kept2 = filterExcluded(await client.search(short, { limit: exclude.length ? MATERIAL_PICK.zzk * 2 : MATERIAL_PICK.zzk, ...opts }), exclude);
            block.entries = kept2.list.slice(0, MATERIAL_PICK.zzk).map((e) => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }));
            if (kept2.excluded) block.reason = block.entries.length ? `按排除规则略去 ${kept2.excluded} 条` : `按「${short}」检索命中的 ${kept2.excluded} 条都被排除规则略去`;
            if (block.status === "ok" && !block.entries.length) block.status = "empty";
            continue;
          }
          block.mode = src.mode;
          const [main, wiki] = await Promise.allSettled([
            // #26 有排除规则时多取一倍，滤掉被排除的再截到 MATERIAL_PICK.zzk 条（排除的不占名额）。
            client.searchKnowledge(short, { mode: src.mode, limit: exclude.length ? MATERIAL_PICK.zzk * 2 : MATERIAL_PICK.zzk, ...opts }),
            src.wiki && terms.length ? client.wikiSearch(terms.slice(0, 4).join("|"), { limit: MATERIAL_PICK.wiki, ...opts }) : Promise.resolve([])
          ]);
          if (main.status === "rejected") throw main.reason;
          const kept = filterExcluded(main.value, exclude);
          block.entries = [...exclude.length ? kept.list.slice(0, MATERIAL_PICK.zzk) : kept.list, ...wiki.status === "fulfilled" ? wiki.value : []].map((e) => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }));
          const notes = [];
          if (kept.excluded) notes.push(block.entries.length ? `按排除规则略去 ${kept.excluded} 条` : `按「${short}」检索命中的 ${kept.excluded} 条都被排除规则略去`);
          if (wiki.status === "rejected") notes.push(`wiki 检索失败：${humanError(wiki.reason, "wiki 读取出错（详情见插件日志）", log)}`);
          block.reason = notes.join("；");
        } else if (src.type === "http-kb") {
          if (deadline.signal.aborted) throw new DeskError("http_timeout", timedOut);
          if (!httpFor) throw new DeskError("unavailable", "HTTP 知识库没有接入");
          const client = await httpFor(src);
          if (!short) {
            block.status = "empty";
            block.reason = "没有可用的检索词";
            continue;
          }
          block.query = short;
          block.mode = src.provider;
          const exclude = src.exclude || [];
          const pick = Math.min(src.top_k || MATERIAL_PICK.http, MATERIAL_PICK.http);
          const kept = filterExcluded(await client.search(short, { limit: exclude.length ? pick * 2 : pick, signal: sig, timeoutMs: prefetchMs }), exclude);
          block.entries = kept.list.slice(0, pick).map((e) => tag({ title: e.title, locator: e.locator, quote: e.quote, mode: e.mode }));
          if (kept.excluded) block.reason = block.entries.length ? `按排除规则略去 ${kept.excluded} 条` : `按「${short}」检索命中的 ${kept.excluded} 条都被排除规则略去`;
        }
        if (block.status === "ok" && !block.entries.length) block.status = "empty";
      } catch (error) {
        block.status = "unavailable";
        block.entries = [];
        const why2 = deadline.signal.aborted && !signal?.aborted ? timedOut : humanError(error, `${TYPE_LABEL[src.type] || "数据源"}读取出错（详情见插件日志）`, log);
        block.reason = `${src.name}不可用：${why2.slice(0, 240)}`;
      }
    }
    return { terms, blocks };
  }
}

// src/server/fts.mjs
import { readdir as readdir5, readFile as readFile7, stat as stat4, mkdir as mkdir6 } from "node:fs/promises";

// src/server/sqlite-reset.mjs
import { rm as rm4 } from "node:fs/promises";
function isCorruptDb(error) {
  const code = Number(error?.errcode);
  if (code === 26 || code === 11) return true;
  return /file is not a database|database disk image is malformed/i.test(String(error?.message || ""));
}
async function removeDbFiles(file) {
  if (!file || file === ":memory:") return;
  for (const f of [file, `${file}-wal`, `${file}-shm`]) await rm4(f, { force: true });
}

// src/server/fts.mjs
import { join as join7, relative, sep, dirname as dirname2 } from "node:path";
import { homedir as homedir3 } from "node:os";
var SEG_MAX = 800;
var FILE_MAX_BYTES = 4 * 1024 * 1024;
var DOC_FILE_MAX_BYTES = 20 * 1024 * 1024;
var TEXT_MAX_CHARS = 2e6;
var RAW_TEXT_EXT = /\.(md|markdown)$/i;
var FAILURES_MAX = 20;
var SKIP_DIR = (name) => name.startsWith(".") || name === "node_modules";
var tick = () => new Promise((resolve2) => setImmediate(resolve2));
function expandHome(p) {
  const raw = String(p || "").trim();
  return raw === "~" ? homedir3() : raw.startsWith("~/") ? join7(homedir3(), raw.slice(2)) : raw;
}
function tildify(p) {
  const home = homedir3();
  return p === home ? "~" : p.startsWith(home + sep) ? `~/${p.slice(home.length + 1)}` : p;
}
function splitSegments(md) {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  const out = [];
  let para = 0;
  let heading = "";
  const flush = (start2, buf2) => {
    if (!buf2.length) return;
    const isHead = buf2.length === 1 && /^#{1,6}\s/.test(buf2[0]);
    if (isHead) {
      heading = buf2[0].replace(/^#+\s*/, "").trim().slice(0, 120);
      out.push({ line: start2, para: 0, heading, text: buf2[0].trim() });
      return;
    }
    para++;
    let chunk = [];
    let chunkStart = start2;
    let len = 0;
    const push = () => {
      if (chunk.length) out.push({ line: chunkStart, para, heading, text: chunk.join("\n") });
      chunk = [];
      len = 0;
    };
    buf2.forEach((ln, k) => {
      if (ln.length > SEG_MAX) {
        push();
        for (let p = 0; p < ln.length; p += SEG_MAX) out.push({ line: start2 + k, para, heading, text: ln.slice(p, p + SEG_MAX) });
        chunkStart = start2 + k + 1;
        return;
      }
      if (len + ln.length > SEG_MAX) {
        push();
        chunkStart = start2 + k;
      }
      chunk.push(ln);
      len += ln.length + 1;
    });
    push();
  };
  let buf = [];
  let start = 0;
  for (; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trim()) {
      flush(start, buf);
      buf = [];
      continue;
    }
    if (/^#{1,6}\s/.test(ln)) {
      flush(start, buf);
      buf = [];
      flush(i + 1, [ln]);
      continue;
    }
    if (!buf.length) start = i + 1;
    buf.push(ln);
  }
  flush(start, buf);
  return out;
}
async function walkRoot(root, include, { signal, onFile, exclude = [] } = {}) {
  const abs = expandHome(root);
  try {
    if (!(await stat4(abs)).isDirectory()) return { root, abs, exists: false, reason: "不是文件夹" };
  } catch {
    return { root, abs, exists: false, reason: "文件夹不存在" };
  }
  const res = (include?.length ? include : DEFAULT_INCLUDE).map(globToRegExp);
  let count = 0;
  const walk = async (dir) => {
    if (signal?.aborted) return;
    let entries;
    try {
      entries = await readdir5(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (signal?.aborted) return;
      const p = join7(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIR(e.name)) await walk(p);
        continue;
      }
      if (!e.isFile()) continue;
      const rel = relative(abs, p).split(sep).join("/");
      if (!res.some((re) => re.test(rel))) continue;
      if (exclude.length && excludedBy(rel, exclude)) continue;
      count++;
      if (onFile && await onFile(p, rel) === false) return;
    }
  };
  await walk(abs);
  return { root, abs, exists: true, count };
}
async function countRoots(roots, include, opts = {}) {
  const out = [];
  for (const root of roots) {
    const r = await walkRoot(root, include, opts);
    out.push({ root, exists: r.exists, count: r.count || 0, ...r.reason ? { reason: `${r.reason}：${root}` } : {} });
  }
  return out;
}
var ftsQuote = (t) => `"${String(t).replace(/"/g, '""')}"`;
var likeEscape = (t) => String(t).replace(/[\\%_]/g, (m) => `\\${m}`);
async function fileText(abs, rel, { signal, extract = extractPlainText } = {}) {
  if (RAW_TEXT_EXT.test(rel)) return { text: await readFile7(abs, "utf8"), truncated: false };
  const buffer = await readFile7(abs);
  const text2 = String(await extract(buffer, rel.split("/").pop(), { signal }) ?? "");
  return text2.length > TEXT_MAX_CHARS ? { text: text2.slice(0, TEXT_MAX_CHARS), truncated: true } : { text: text2, truncated: false };
}
var isAbort = (error, signal) => error?.name === "AbortError" || Boolean(signal?.aborted);
var LocalIndex = class {
  /** opts.extract：单测注入的抽取函数（缺省 extractPlainText）。 */
  constructor(file, { extract } = {}) {
    this.file = file;
    this.db = null;
    this.busy = false;
    this.extract = extract || extractPlainText;
  }
  async open() {
    if (this.db) return this.db;
    await mkdir6(dirname2(this.file), { recursive: true });
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(this.file);
    try {
      db.exec(`pragma journal_mode = wal;
      create table if not exists meta(k text primary key, v text);
      create table if not exists files(path text primary key, root text not null, mtime real not null, size integer not null, segs integer not null);
      create virtual table if not exists segs using fts5(text, path unindexed, line unindexed, para unindexed, heading unindexed, tokenize = 'trigram');`);
    } catch (error) {
      try {
        db.close();
      } catch {
      }
      throw error;
    }
    this.db = db;
    return db;
  }
  close() {
    try {
      this.db?.close();
    } catch {
    }
    this.db = null;
  }
  async status() {
    const db = await this.open();
    const get = (k) => db.prepare("select v from meta where k = ?").get(k)?.v || "";
    return {
      files: db.prepare("select count(*) as n from files").get().n,
      segs: db.prepare("select coalesce(sum(segs), 0) as n from files").get().n,
      built_at: get("built_at"),
      roots: get("roots") ? JSON.parse(get("roots")) : []
    };
  }
  /**
   * 增量重建：文件 mtime 与大小都没变的跳过；变了的删旧段再入；这次没遍历到的（删了、移出根目录、不再命中 include）从库里删掉。
   * 根目录不存在不抛错，记进 missing（「文件夹不存在：…」），其余根照常建。onProgress({done, total, file}) 每个文件报一次。
   */
  async reindex({ roots = [], include = DEFAULT_INCLUDE, exclude = [] } = {}, { signal, onProgress } = {}) {
    if (this.busy) throw new DeskError("busy", "这个数据源正在重建索引，等它结束再试");
    this.busy = true;
    try {
      try {
        return await this.rebuild({ roots, include, exclude }, { signal, onProgress });
      } catch (error) {
        if (!isCorruptDb(error)) throw error;
        this.close();
        await removeDbFiles(this.file);
        return await this.rebuild({ roots, include, exclude }, { signal, onProgress });
      }
    } finally {
      this.busy = false;
    }
  }
  async rebuild({ roots, include, exclude }, { signal, onProgress } = {}) {
    const t0 = Date.now();
    {
      const db = await this.open();
      const files = [];
      const missing = [];
      for (const root of roots) {
        const r = await walkRoot(root, include, { signal, exclude, onFile: (abs, rel) => {
          files.push({ abs, rel, root });
        } });
        if (!r.exists) missing.push(`${r.reason}：${root}`);
      }
      if (signal?.aborted) throw new DeskError("aborted", "重建索引已中止");
      const known = new Map(db.prepare("select path, mtime, size from files").all().map((r) => [r.path, r]));
      const seen = /* @__PURE__ */ new Set();
      const delSegs = db.prepare("delete from segs where path = ?");
      const delFile = db.prepare("delete from files where path = ?");
      const insSeg = db.prepare("insert into segs(text, path, line, para, heading) values (?, ?, ?, ?, ?)");
      const upFile = db.prepare("insert or replace into files(path, root, mtime, size, segs) values (?, ?, ?, ?, ?)");
      let indexed = 0, skipped = 0, tooLarge = 0, failed = 0, done = 0;
      const failures = [];
      const fail = (f, why2) => {
        failed++;
        if (failures.length < FAILURES_MAX) failures.push(`${f.rel}：${String(why2 || "读不出").replace(/\s+/g, " ").slice(0, 200)}`);
      };
      for (const f of files) {
        if (signal?.aborted) throw new DeskError("aborted", "重建索引已中止");
        seen.add(f.abs);
        done++;
        let st2;
        try {
          st2 = await stat4(f.abs);
        } catch {
          fail(f, "读不出文件信息");
          continue;
        }
        const old = known.get(f.abs);
        if (old && old.mtime === st2.mtimeMs && old.size === st2.size) {
          skipped++;
          if (done % 200 === 0) {
            onProgress?.({ done, total: files.length, file: f.rel });
            await tick();
          }
          continue;
        }
        if (st2.size > (RAW_TEXT_EXT.test(f.rel) ? FILE_MAX_BYTES : DOC_FILE_MAX_BYTES)) {
          tooLarge++;
          if (old) {
            delSegs.run(f.abs);
            delFile.run(f.abs);
          }
          continue;
        }
        let text2;
        try {
          ({ text: text2 } = await fileText(f.abs, f.rel, { signal, extract: this.extract }));
        } catch (error) {
          if (isAbort(error, signal)) throw new DeskError("aborted", "重建索引已中止");
          fail(f, error?.message);
          onProgress?.({ done, total: files.length, file: f.rel });
          await tick();
          continue;
        }
        const segs = splitSegments(text2);
        db.exec("begin");
        try {
          delSegs.run(f.abs);
          for (const s2 of segs) insSeg.run(s2.text, f.abs, s2.line, s2.para, s2.heading);
          upFile.run(f.abs, f.root, st2.mtimeMs, st2.size, segs.length);
          db.exec("commit");
        } catch (error) {
          db.exec("rollback");
          throw error;
        }
        indexed++;
        onProgress?.({ done, total: files.length, file: f.rel });
        await tick();
      }
      let removed = 0;
      for (const path of known.keys()) if (!seen.has(path)) {
        delSegs.run(path);
        delFile.run(path);
        removed++;
      }
      const builtAt = (/* @__PURE__ */ new Date()).toISOString();
      db.prepare("insert or replace into meta(k, v) values (?, ?)").run("built_at", builtAt);
      db.prepare("insert or replace into meta(k, v) values (?, ?)").run("roots", JSON.stringify(roots));
      const st = await this.status();
      return { total: files.length, indexed, skipped, removed, too_large: tooLarge, failed, failures, missing, files: st.files, segs: st.segs, built_at: builtAt, ms: Date.now() - t0 };
    }
  }
  /**
   * 查询：terms 是检索词列表（一个词也行）。三字符以上的词合成一条 MATCH（"a" OR "b"），不足三字符的逐个 LIKE。
   * 一段命中的不同词越多越靠前，同数按 bm25。返回 { mode, terms, hits:[{path（~/…）, rel, line, para, heading, snippet, score, matched}] }。
   */
  async search(terms, { limit = 6, exclude = [] } = {}) {
    const db = await this.open();
    const list = [...new Set((Array.isArray(terms) ? terms : [terms]).map((t) => String(t).trim()).filter(Boolean))];
    const long = list.filter((t) => [...t].length >= 3);
    const short = list.filter((t) => [...t].length < 3);
    const rows = /* @__PURE__ */ new Map();
    const take = (r, bm) => {
      const cur = rows.get(r.id) || { ...r, bm: 0 };
      if (bm !== void 0) cur.bm = Math.min(cur.bm, bm);
      rows.set(r.id, cur);
    };
    if (long.length) for (const r of db.prepare("select rowid as id, path, line, para, heading, text, bm25(segs) as r from segs where segs match ? order by r limit 300").all(long.map(ftsQuote).join(" OR "))) take(r, r.r);
    for (const t of short) for (const r of db.prepare("select rowid as id, path, line, para, heading, text from segs where text like ? escape '\\' limit 150").all(`%${likeEscape(t)}%`)) take(r);
    const rootOf = db.prepare("select root from files where path = ?");
    let excluded = 0;
    const hits = [...rows.values()].map((r) => {
      const low = r.text.toLowerCase();
      const matched = list.filter((t) => low.includes(t.toLowerCase()));
      const root = rootOf.get(r.path)?.root || "";
      const rel = root ? relative(expandHome(root), r.path).split(sep).join("/") : r.path;
      return { ...r, matched, rel };
    }).filter((r) => r.matched.length).filter((r) => {
      if (exclude.length && excludedBy(r.rel, exclude)) {
        excluded++;
        return false;
      }
      return true;
    }).sort((a, b) => b.matched.length - a.matched.length || a.bm - b.bm || a.path.localeCompare(b.path) || a.line - b.line).slice(0, limit).map((r) => ({ path: tildify(r.path), rel: r.rel, line: Number(r.line), para: Number(r.para), heading: String(r.heading || ""), snippet: snippetAround(r.text, r.matched, SNIPPET_MAX), score: r.matched.length, matched: r.matched }));
    return { mode: long.length && short.length ? "fts+like" : long.length ? "fts" : "like", terms: list, hits, excluded };
  }
};

// src/server/http-kb.mjs
var HTTP_TIMEOUT_MS = 2e4;
var HTTP_RESPONSE_MAX = 5 * 1024 * 1024;
var HTTP_DATASETS_PER_QUERY = 5;
var trimSlash = (u) => String(u || "").trim().replace(/\/+$/, "");
var label = (src) => HTTP_PROVIDER_LABEL[src.provider] || "HTTP 知识库";
var difyBase = (url) => {
  const b = trimSlash(url);
  return /\/v1$/.test(b) ? b : `${b}/v1`;
};
var ragflowBase = (url) => trimSlash(url).replace(/\/api\/v1$/, "");
var fastgptBase = (url) => trimSlash(url).replace(/\/api$/, "");
function fillTemplate(template, vars) {
  const walk = (v) => {
    if (typeof v === "string") {
      const whole = v.match(/^\{\{(\w+)\}\}$/);
      if (whole && Object.prototype.hasOwnProperty.call(vars, whole[1])) return vars[whole[1]];
      return v.replace(/\{\{(\w+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? Array.isArray(vars[k]) ? vars[k].join(",") : String(vars[k]) : m);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(JSON.parse(template));
}
function buildRequests(src, query, limit, apiKey = "") {
  const json = { "content-type": "application/json", accept: "application/json" };
  const bearer = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
  const ids = (src.dataset_ids || []).slice(0, HTTP_DATASETS_PER_QUERY);
  if (src.provider === "dify") {
    return ids.map((id) => ({ url: `${difyBase(src.url)}/datasets/${encodeURIComponent(id)}/retrieve`, method: "POST", headers: { ...json, ...bearer }, body: { query }, dataset: id }));
  }
  if (src.provider === "ragflow") {
    return [{ url: `${ragflowBase(src.url)}/api/v1/retrieval`, method: "POST", headers: { ...json, ...bearer }, body: { question: query, dataset_ids: src.dataset_ids || [], page: 1, page_size: limit } }];
  }
  if (src.provider === "fastgpt") {
    return ids.map((id) => ({ url: `${fastgptBase(src.url)}/api/core/dataset/searchTest`, method: "POST", headers: { ...json, ...bearer }, body: { datasetId: id, text: query, limit: 5e3, similarity: 0, searchMode: "embedding", usingReRank: false }, dataset: id }));
  }
  const vars = { query, top_k: limit, dataset_id: (src.dataset_ids || [])[0] || "", dataset_ids: src.dataset_ids || [], api_key: apiKey };
  const headers = {};
  let usedKey = false;
  for (const [k, v] of Object.entries(src.headers || {})) {
    if (String(v).includes("{{api_key}}")) usedKey = true;
    headers[k.toLowerCase()] = String(v).replace(/\{\{(\w+)\}\}/g, (m, name) => name === "api_key" ? apiKey : name === "query" ? query : name === "top_k" ? String(limit) : m);
  }
  const method = src.method || HTTP_CUSTOM_DEFAULTS.method;
  const urlVars = { ...vars, api_key: "" };
  const url = String(src.url || "").replace(/\{\{(\w+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(urlVars, k) && k !== "api_key" ? encodeURIComponent(Array.isArray(urlVars[k]) ? urlVars[k].join(",") : String(urlVars[k])) : m);
  const out = { url, method, headers: { accept: "application/json", ...method === "POST" ? { "content-type": "application/json" } : {}, ...!usedKey ? bearer : {}, ...headers } };
  if (method === "POST") out.body = fillTemplate(src.body_template || HTTP_CUSTOM_DEFAULTS.body_template, vars);
  return [out];
}
var num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
var text = (v) => typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
function parseResponse(src, json, query) {
  const terms = String(query).split(/\s+/).filter(Boolean);
  const mode = src.provider;
  const entry = (title, content, locator, score) => ({ title: String(title || "（无标题）").slice(0, 300), locator, quote: snippetAround(String(content || ""), terms, SNIPPET_MAX), score: num(score), mode });
  if (src.provider === "dify") {
    const recs = Array.isArray(json?.records) ? json.records : null;
    if (!recs) throw new DeskError("http_protocol", "Dify 返回的内容里没有 records 列表（请核对服务地址是否为 Dify API 地址，如 https://api.dify.ai/v1）");
    return recs.filter((r) => text(r?.segment?.content)).map((r, i) => entry(r.segment.document?.name, r.segment.content, Number.isFinite(Number(r.segment.position)) ? `第 ${Number(r.segment.position)} 段` : `第 ${i + 1} 条`, r.score));
  }
  if (src.provider === "ragflow") {
    if (json && json.code !== void 0 && json.code !== 0) throw new DeskError("http_error", `RAGFlow 返回错误（code ${json.code}）：${text(json.message).slice(0, 200) || "未知错误"}`);
    const chunks = Array.isArray(json?.data?.chunks) ? json.data.chunks : null;
    if (!chunks) throw new DeskError("http_protocol", "RAGFlow 返回的内容里没有 data.chunks 列表（请核对服务地址，如 http://<主机>:9380）");
    return chunks.filter((c) => text(c?.content || c?.content_with_weight)).map((c, i) => entry(c.document_keyword || c.docnm_kwd || c.document_name, c.content || c.content_with_weight, `第 ${i + 1} 条`, c.similarity ?? c.vector_similarity));
  }
  if (src.provider === "fastgpt") {
    if (json && json.code !== void 0 && json.code !== 200) throw new DeskError("http_error", `FastGPT 返回错误（code ${json.code}）：${text(json.message || json.statusText).slice(0, 200) || "未知错误"}`);
    const list2 = Array.isArray(json?.data?.list) ? json.data.list : Array.isArray(json?.data) ? json.data : null;
    if (!list2) throw new DeskError("http_protocol", "FastGPT 返回的内容里没有 data.list 列表（请核对服务地址，如 https://api.fastgpt.in 或自部署地址）");
    return list2.filter((x) => text(x?.q) || text(x?.a)).map((x, i) => {
      const score = Array.isArray(x.score) ? x.score[0]?.value : x.score;
      return entry(x.sourceName, [text(x.q), text(x.a)].filter(Boolean).join("\n"), Number.isFinite(Number(x.chunkIndex)) ? `第 ${Number(x.chunkIndex) + 1} 块` : `第 ${i + 1} 条`, score);
    });
  }
  const path = src.result_path ?? HTTP_CUSTOM_DEFAULTS.result_path;
  const list = path ? getPath(json, path) : json;
  if (!Array.isArray(list)) throw new DeskError("http_protocol", `按结果路径「${path || "（顶层）"}」没有取到列表，请核对 result_path`);
  const tf = parsePath(src.title_field ?? HTTP_CUSTOM_DEFAULTS.title_field) || [];
  const cf = parsePath(src.content_field ?? HTTP_CUSTOM_DEFAULTS.content_field) || [];
  const sf = parsePath(src.score_field ?? HTTP_CUSTOM_DEFAULTS.score_field) || [];
  const out = [];
  list.forEach((x, i) => {
    const content = typeof x === "string" ? x : cf.length ? text(getPath(x, cf)) : "";
    if (!content) return;
    out.push(entry(typeof x === "string" ? "" : tf.length ? text(getPath(x, tf)) : "", content, `第 ${i + 1} 条`, typeof x === "string" || !sf.length ? 0 : getPath(x, sf)));
  });
  return out;
}
function statusError(status, src, detail) {
  const who = label(src);
  const tail = detail ? `：${detail}` : "";
  if (status === 401 || status === 403) return new DeskError("http_auth", `${who} 鉴权失败（HTTP ${status}）：API Key 无效、过期或没有这个知识库的权限，请到设置页「数据源」重新填写${tail}`);
  if (status === 404) return new DeskError("http_not_found", `${who} 地址不对或知识库不存在（HTTP 404），请核对服务地址与知识库 ID${tail}`);
  if (status === 429) return new DeskError("http_busy", `${who} 请求过于频繁（HTTP 429），稍后再试`);
  if (status >= 300 && status < 400) return new DeskError("http_redirect", `${who} 返回跳转（HTTP ${status}），为防止密钥被带到别的主机不跟随跳转：请把服务地址改成跳转后的地址（常见是 http 改 https）`);
  return new DeskError("http_http", `${who} 返回 HTTP ${status}，请稍后再试或检查服务${tail}`);
}
function netError2(error, src, ms, timedOut) {
  const who = label(src);
  if (timedOut) return new DeskError("http_timeout", `${who} ${Math.round(ms / 1e3)} 秒内没有响应，已放弃`);
  if (error?.name === "AbortError") return new DeskError("http_aborted", `${who} 请求已中止`);
  const code = error?.cause?.code || error?.code || "";
  const why2 = { ENOTFOUND: "域名解析失败", ECONNREFUSED: "连接被拒绝", ECONNRESET: "连接被重置", ETIMEDOUT: "连接超时", CERT_HAS_EXPIRED: "证书已过期", DEPTH_ZERO_SELF_SIGNED_CERT: "自签名证书不受信任", UND_ERR_CONNECT_TIMEOUT: "连接超时" }[code] || "网络不通或地址不对";
  return new DeskError("http_network", `连不上 ${who}（${why2}${code ? `，${code}` : ""}）`);
}
var HttpKbClient = class {
  /** @param {{src: object, apiKey?: string, fetch?: typeof fetch, timeoutMs?: number}} opts */
  constructor({ src, apiKey = "", fetch: fetchImpl = globalThis.fetch, timeoutMs = HTTP_TIMEOUT_MS }) {
    this.src = src;
    this.key = () => apiKey;
    this.redact = (s2) => apiKey ? String(s2).split(apiKey).join("***") : String(s2);
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }
  async send(req, { signal, timeoutMs = this.timeoutMs } = {}) {
    const ms = Math.min(timeoutMs, this.timeoutMs);
    const timer = new AbortController();
    const t = setTimeout(() => timer.abort(), ms);
    const sig = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal;
    try {
      const res = await this.fetch(req.url, { method: req.method, signal: sig, redirect: "manual", headers: req.headers, ...req.body !== void 0 ? { body: JSON.stringify(req.body) } : {} });
      const raw = await res.text();
      if (raw.length > HTTP_RESPONSE_MAX) throw new DeskError("http_protocol", `${label(this.src)} 返回的内容超过 ${HTTP_RESPONSE_MAX / 1024 / 1024}MB，已放弃`);
      let json = null;
      try {
        json = JSON.parse(raw);
      } catch {
      }
      if (!res.ok) {
        const detail = json && typeof json === "object" ? text(json.message || json.msg || json.error?.message || json.error || json.statusText) : "";
        throw statusError(res.status, this.src, this.redact(detail).replace(/\s+/g, " ").slice(0, 200));
      }
      if (json === null) throw new DeskError("http_protocol", `${label(this.src)} 返回的不是 JSON（请核对服务地址是不是检索接口）`);
      return json;
    } catch (error) {
      if (error instanceof DeskError) throw error;
      throw netError2(error, this.src, ms, timer.signal.aborted && !signal?.aborted);
    } finally {
      clearTimeout(t);
    }
  }
  /** 检索：按服务类型发请求（多个知识库并发），合并后按分数从高到低，截到 limit 条。 */
  async search(query, { limit = this.src.top_k || 6, signal, timeoutMs } = {}) {
    const reqs = buildRequests(this.src, query, limit, this.key());
    if (!reqs.length) throw new DeskError("unavailable", "没有填知识库 ID（dataset_ids）");
    const clean = (error) => {
      throw error instanceof DeskError ? new DeskError(error.code, this.redact(error.message)) : error;
    };
    const got = await Promise.allSettled(reqs.map((r) => this.send(r, { signal, timeoutMs }).then((json) => parseResponse(this.src, json, query)).catch(clean)));
    const ok = got.filter((g) => g.status === "fulfilled").flatMap((g) => g.value);
    const bad = got.find((g) => g.status === "rejected");
    if (bad && got.every((g) => g.status === "rejected")) throw bad.reason;
    return ok.sort((a, b) => b.score - a.score).slice(0, limit);
  }
};

// src/server/docindex.mjs
import { readdir as readdir6, readFile as readFile8, stat as stat5, mkdir as mkdir7 } from "node:fs/promises";
var import_yaml6 = __toESM(require_dist(), 1);
import { join as join8, dirname as dirname3 } from "node:path";
import { createHash as createHash3 } from "node:crypto";
var DOC_SEG_MAX = 800;
var DOC_SNIPPET_MAX = 160;
var DOC_SEARCH_MAX = 50;
var DOC_LIKE_MAX = 4e3;
var tick2 = () => new Promise((resolve2) => setImmediate(resolve2));
var ftsQuote2 = (t) => `"${String(t).replace(/"/g, '""')}"`;
var likeEscape2 = (t) => String(t).replace(/[\\%_]/g, (m) => `\\${m}`);
var str4 = (v) => v === null || v === void 0 ? "" : String(v);
var docIndexFile = (dataDir, root) => join8(dataDir, "docindex", `${createHash3("sha256").update(String(root)).digest("hex").slice(0, 16)}.sqlite`);
var queryTerms = (q) => [...new Set(String(q ?? "").split(/[\s\u3000]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
function docSegments(body) {
  const out = [];
  let heading = "";
  for (const p of paragraphs(String(body ?? ""))) {
    if (p.heading) {
      heading = p.text.replace(/^#+\s*/, "").trim().slice(0, 120);
      out.push({ para: 0, heading, text: p.text.trim() });
      continue;
    }
    for (let i = 0; i < p.text.length; i += DOC_SEG_MAX) out.push({ para: p.n, heading, text: p.text.slice(i, i + DOC_SEG_MAX) });
  }
  return out;
}
async function sigOf(dir) {
  const a = await stat5(join8(dir, "draft.md"));
  const b = await stat5(join8(dir, "meta.yaml"));
  return `${a.ino}:${a.size}:${a.mtimeMs}|${b.ino}:${b.size}:${b.mtimeMs}`;
}
async function safeDir2(dir) {
  try {
    return (await readdir6(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).filter((n) => !n.startsWith("."));
  } catch {
    return [];
  }
}
var DocIndex = class {
  /** file 为 ':memory:' 时库只在内存里（插件没有私有目录时的退路：仍能搜，宿主重载后重建）。 */
  constructor(file) {
    this.file = file;
    this.db = null;
    this.queue = Promise.resolve();
  }
  /** 写库操作串行（sync 跨多个 await，两个 sync 交错会重复入段）。 */
  serial(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {
    });
    return next;
  }
  async open() {
    if (this.db) return this.db;
    if (this.file !== ":memory:") await mkdir7(dirname3(this.file), { recursive: true });
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(this.file);
    try {
      db.exec(`pragma journal_mode = ${this.file === ":memory:" ? "memory" : "wal"};
      create table if not exists meta(k text primary key, v text);
      create table if not exists docs(doc_id text primary key, title text not null, stage text not null, preset text not null, project text not null, sig text not null, segs integer not null);
      create virtual table if not exists segs using fts5(text, doc_id unindexed, para unindexed, heading unindexed, tokenize = 'trigram');`);
    } catch (error) {
      try {
        db.close();
      } catch {
      }
      throw error;
    }
    this.db = db;
    return db;
  }
  close() {
    try {
      this.db?.close();
    } catch {
    }
    this.db = null;
  }
  async status() {
    const db = await this.open();
    return { docs: db.prepare("select count(*) as n from docs").get().n, segs: db.prepare("select coalesce(sum(segs), 0) as n from docs").get().n, built_at: db.prepare("select v from meta where k = 'synced_at'").get()?.v || "" };
  }
  /** 一篇稿入库（调用方持有 serial）：读 meta + 正文，删旧段写新段。 */
  async put(db, repo, id, sig) {
    const dir = repo.dirOf(id);
    const meta = import_yaml6.default.parse(await readFile8(join8(dir, "meta.yaml"), "utf8")) || {};
    const body = await readFile8(join8(dir, "draft.md"), "utf8");
    const segs = docSegments(body);
    db.exec("begin");
    try {
      db.prepare("delete from segs where doc_id = ?").run(id);
      const ins = db.prepare("insert into segs(text, doc_id, para, heading) values (?, ?, ?, ?)");
      for (const s2 of segs) ins.run(s2.text, id, s2.para, s2.heading);
      db.prepare("insert or replace into docs(doc_id, title, stage, preset, project, sig, segs) values (?, ?, ?, ?, ?, ?, ?)").run(id, str4(meta.title).slice(0, 200), str4(meta.stage) || "draft", str4(meta.preset) || "blank", str4(meta.project).slice(0, 200), sig, segs.length);
      db.exec("commit");
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }
  drop(db, id) {
    db.prepare("delete from segs where doc_id = ?").run(id);
    db.prepare("delete from docs where doc_id = ?").run(id);
  }
  /**
   * 增量同步整个稿件仓库：签名没变的跳过；变了的重入；库里有、仓库里没有的删掉。full=true 时清库重建（「重建索引」）。
   * 返回 {total, indexed, skipped, removed, failed, docs, segs, ms}。
   */
  sync(repo, { signal, full = false } = {}) {
    return this.serial(async () => {
      try {
        return await this.syncNow(repo, { signal, full });
      } catch (error) {
        if (!isCorruptDb(error)) throw error;
        this.close();
        await removeDbFiles(this.file);
        return await this.syncNow(repo, { signal, full: true });
      }
    });
  }
  /** sync 的本体（调用方持有 serial）。 */
  async syncNow(repo, { signal, full = false } = {}) {
    {
      const t0 = Date.now();
      const db = await this.open();
      if (full) db.exec("delete from segs; delete from docs;");
      const known = new Map(db.prepare("select doc_id, sig from docs").all().map((r) => [r.doc_id, r.sig]));
      const seen = /* @__PURE__ */ new Set();
      let total = 0, indexed = 0, skipped = 0, failed = 0;
      const docs = join8(repo.root, "docs");
      for (const y of await safeDir2(docs)) for (const m of await safeDir2(join8(docs, y))) for (const id of await safeDir2(join8(docs, y, m))) {
        if (signal?.aborted) throw Object.assign(new Error("稿库索引已中止"), { aborted: true });
        if (!ID_RE.test(id)) continue;
        total++;
        let sig;
        try {
          sig = await sigOf(join8(docs, y, m, id));
        } catch {
          failed++;
          continue;
        }
        seen.add(id);
        if (known.get(id) === sig) {
          skipped++;
          continue;
        }
        try {
          await this.put(db, repo, id, sig);
          indexed++;
        } catch {
          failed++;
          seen.delete(id);
          continue;
        }
        await tick2();
      }
      let removed = 0;
      for (const id of known.keys()) if (!seen.has(id)) {
        this.drop(db, id);
        removed++;
      }
      db.prepare("insert or replace into meta(k, v) values (?, ?)").run("synced_at", (/* @__PURE__ */ new Date()).toISOString());
      const st = await this.status();
      return { total, indexed, skipped, removed, failed, docs: st.docs, segs: st.segs, ms: Date.now() - t0 };
    }
  }
  /** 只更新一篇（保存、新建、定稿、归档、另起新稿之后立即调）。稿已不在则从库里删掉。返回 'indexed' | 'removed'。 */
  update(repo, id) {
    return this.serial(async () => {
      const db = await this.open();
      let sig;
      try {
        sig = await sigOf(repo.dirOf(id));
      } catch {
        this.drop(db, id);
        return "removed";
      }
      await this.put(db, repo, id, sig);
      return "indexed";
    });
  }
  /**
   * 检索：query 按空白切成词，一段里每个词都出现才算命中（AND）。三字符以上的词走 FTS5 MATCH（bm25 排序），
   * 全是两字词时退回 LIKE 全表扫。同一段被切成多块时只留一条。stages 给出时只要这些阶段的稿。
   * 返回 {mode, terms, hits:[{doc_id, title, stage, preset, project, para, heading, snippet}], docs（命中的稿数）}；无命中 hits 为空数组。
   */
  async search(query, { limit = 20, stages = null } = {}) {
    const terms = queryTerms(query);
    const db = await this.open();
    if (!terms.length) return { mode: "none", terms, hits: [], docs: 0 };
    const long = terms.filter((t) => [...t].length >= 3);
    const short = terms.filter((t) => [...t].length < 3);
    let rows;
    if (long.length) rows = db.prepare("select rowid as id, doc_id, para, heading, text, bm25(segs) as r from segs where segs match ? order by r limit 2000").all(long.map(ftsQuote2).join(" AND "));
    else rows = db.prepare(`select rowid as id, doc_id, para, heading, text, 0 as r from segs where ${short.map(() => "text like ? escape '\\'").join(" and ")} limit ${DOC_LIKE_MAX}`).all(...short.map((t) => `%${likeEscape2(t)}%`));
    const lows = terms.map((t) => t.toLowerCase());
    const docRow = db.prepare("select title, stage, preset, project from docs where doc_id = ?");
    const seen = /* @__PURE__ */ new Set();
    const hits = [];
    for (const r of rows) {
      const low = String(r.text).toLowerCase();
      if (!lows.every((t) => low.includes(t))) continue;
      const key = `${r.doc_id}\0${r.para}${Number(r.para) === 0 ? `\0${r.id}` : ""}`;
      if (seen.has(key)) continue;
      const d = docRow.get(r.doc_id);
      if (!d) continue;
      if (stages?.length && !stages.includes(d.stage)) continue;
      seen.add(key);
      hits.push({ doc_id: String(r.doc_id), title: d.title, stage: d.stage, preset: d.preset, project: d.project, para: Number(r.para), heading: String(r.heading || ""), snippet: snippetAround(r.text, terms, DOC_SNIPPET_MAX), r: r.r });
    }
    const out = hits.slice(0, Math.max(1, Math.min(DOC_SEARCH_MAX, limit))).map(({ r, ...h }) => h);
    return { mode: long.length && short.length ? "fts+like" : long.length ? "fts" : "like", terms, hits: out, docs: new Set(hits.map((h) => h.doc_id)).size };
  }
};

// src/server/check-core.mjs
var CN_DIGIT2 = { "〇": 0, 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
var CN_SMALL = { 十: 10, 百: 100, 千: 1e3 };
var CN_BIG = { 万: 1e4, 亿: 1e8 };
function cnToNumber(s2) {
  const t = String(s2 || "");
  if (!t) return null;
  for (const ch of t) if (!(ch in CN_DIGIT2) && !(ch in CN_SMALL) && !(ch in CN_BIG)) return null;
  if (!/[〇零一二三四五六七八九两十]/.test(t)) return null;
  if (![...t].some((ch) => ch in CN_SMALL || ch in CN_BIG)) return Number([...t].map((ch) => CN_DIGIT2[ch]).join(""));
  let total = 0;
  let section = 0;
  let num2 = 0;
  for (const ch of t) {
    if (ch in CN_DIGIT2) num2 = CN_DIGIT2[ch];
    else if (ch in CN_SMALL) {
      section += (num2 || 1) * CN_SMALL[ch];
      num2 = 0;
    } else if (ch === "万") {
      total += (section + num2) * 1e4;
      section = 0;
      num2 = 0;
    } else {
      total = (total + section + num2) * 1e8;
      section = 0;
      num2 = 0;
    }
  }
  return total + section + num2;
}
var UNITS = ["平方公里", "平方米", "平米", "人次", "场次", "公顷", "公里", "千米", "小时", "分钟", "个月", "元", "%", "％", "个", "年", "月", "日", "号", "项", "人", "次", "届", "条", "家", "场", "名", "位", "天", "期", "批", "类", "所", "座", "台", "种", "篇", "份", "成", "倍", "亩", "米", "岁", "户", "件", "套", "间", "辆", "部", "吨", "架", "幅", "处"];
var UNIT_RE = UNITS.map((u) => u.replace(/[%％]/g, (m) => `\\${m}`)).join("|");
var CN_CHARS = "〇零一二三四五六七八九十百千万亿两";
var NUM_RE = new RegExp(`(?<![\\d.])(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(万|亿|千)?\\s*(${UNIT_RE})?|(?<![${CN_CHARS}第])([${CN_CHARS}]+)(${UNIT_RE})`, "g");
function numbersIn(text2) {
  const out = [];
  const s2 = String(text2 || "");
  NUM_RE.lastIndex = 0;
  let m;
  while (m = NUM_RE.exec(s2)) {
    if (m[1] !== void 0) {
      const base = Number(m[1].replace(/,/g, ""));
      if (!Number.isFinite(base)) continue;
      const mult = m[2] ? { 万: 1e4, 亿: 1e8, 千: 1e3 }[m[2]] : 1;
      out.push({ raw: m[0].trim(), start: m.index, end: m.index + m[0].trimEnd().length, value: round(base * mult), unit: normUnit(m[3] || ""), form: "arabic", digits: m[1], mult: m[2] || "" });
    } else {
      const v = cnToNumber(m[4]);
      if (v === null) continue;
      if (m[4] === "一" && m.index > 0 && /[\u4e00-\u9fa5]/.test(s2[m.index - 1])) continue;
      out.push({ raw: m[0], start: m.index, end: m.index + m[0].length, value: v, unit: normUnit(m[5]), form: "chinese", digits: m[4], mult: "" });
    }
  }
  return out;
}
var round = (n) => Math.round(n * 1e6) / 1e6;
var normUnit = (u) => u === "％" ? "%" : u === "平米" ? "平方米" : u;
var sameValue = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
var show = (n) => `${n.raw}`;
var SENT_END = /[。；！？!?;\n]/;
var TERM_WINDOW = 24;
var TAIL_WORDS = ["达到", "超过", "突破", "实现", "累计", "共计", "合计", "约为", "约", "达", "为", "是", "共", "近", "逾", "超", "计", "有", "了", "的", "在", "至", "到", "和", "与", "及"];
var STOP_TERMS = /* @__PURE__ */ new Set(["同比", "环比", "增长", "其中", "全年", "比上年", "较上年", "分别", "以上", "左右", "其余", "另有", "合计", "共计", "累计", "我们"]);
function termBefore(text2, index) {
  let i = index;
  let j = index;
  while (j > 0 && /[\u4e00-\u9fa5]/.test(text2[j - 1]) && index - j < 12) j--;
  let t = text2.slice(j, i);
  for (let changed = true; changed && t; ) {
    changed = false;
    for (const w of TAIL_WORDS) if (t.endsWith(w) && t.length > w.length) {
      t = t.slice(0, -w.length);
      changed = true;
      break;
    }
  }
  t = t.slice(-6);
  if (t.length < 2 || STOP_TERMS.has(t)) return "";
  return t;
}
var CLAUSE_END = /[，,、：:。；！？!?;\n]/;
function numbersAfter(text2, term) {
  const out = [];
  if (!term) return out;
  let i = text2.indexOf(term);
  while (i !== -1) {
    let clauseStart = i;
    while (clauseStart > 0 && !CLAUSE_END.test(text2[clauseStart - 1]) && i - clauseStart < TERM_WINDOW) clauseStart--;
    const before = numbersIn(text2.slice(clauseStart, i)).filter((n) => n.unit && i - (n.end + clauseStart) <= 2).at(-1);
    if (before) out.push({ at: i, num: { ...before, start: before.start + clauseStart, end: before.end + clauseStart } });
    else {
      const from = i + term.length;
      let end = from;
      while (end < text2.length && end - from < TERM_WINDOW && !CLAUSE_END.test(text2[end])) end++;
      const nums = numbersIn(text2.slice(from, end));
      if (nums.length) {
        const n = nums[0];
        out.push({ at: i, num: { ...n, start: n.start + from, end: n.end + from } });
      }
    }
    i = text2.indexOf(term, i + term.length);
  }
  return out;
}
function sourceNumber(quote, term) {
  const min = Math.min(term.length, 4);
  for (let len = term.length; len >= min; len--) {
    const t = term.slice(-len);
    const hit = numbersAfter(quote, t)[0];
    if (!hit) continue;
    let label2 = t;
    for (let k = min; k < t.length; k++) {
      const u = t.slice(-k);
      if (numbersAfter(quote, u)[0]?.num.start === hit.num.start) {
        label2 = u;
        break;
      }
    }
    return { term: label2, num: hit.num };
  }
  return null;
}
var blocksOf = (body) => paragraphs(String(body || ""));
var clip3 = (s2, n) => String(s2).length > n ? `${String(s2).slice(0, n - 1)}…` : String(s2);
function sentenceAround(text2, start, end) {
  let a = start;
  let b = end;
  while (a > 0 && !SENT_END.test(text2[a - 1]) && start - a < 60) a--;
  while (b < text2.length && !SENT_END.test(text2[b]) && b - end < 60) b++;
  return clip3(text2.slice(a, Math.min(text2.length, b + 1)).trim(), 120);
}
function ledgerNumber(item) {
  const nums = numbersIn(`${String(item?.value ?? "").trim()}${String(item?.unit ?? "").trim()}`);
  if (nums.length !== 1) return null;
  return nums[0];
}
function checkNumbers(body, { ledger = [], ledgerFile = "", sources = [] } = {}) {
  const issues = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (issue) => {
    const k = `${issue.para}\0${issue.quote}\0${issue.message}`;
    if (!seen.has(k)) {
      seen.add(k);
      issues.push(issue);
    }
  };
  const blocks = blocksOf(body);
  for (const item of ledger) {
    const want = ledgerNumber(item);
    if (!want) continue;
    const terms = [item.key, ...Array.isArray(item.aliases) ? item.aliases : []].map((t) => String(t || "").trim()).filter((t) => t.length >= 2);
    for (const b of blocks) for (const term of terms) for (const hit of numbersAfter(b.text, term)) {
      const got = hit.num;
      const quote = sentenceAround(b.text, hit.at, got.end);
      const basis = `台账 ${ledgerFile || "ledger/"} ·「${item.key}」${item.value}${item.unit || ""}${item.source_ref ? `（出处：${item.source_ref}）` : ""}`;
      if (got.unit && want.unit && got.unit !== want.unit) {
        push({ kind: "number", level: "error", para: b.n, quote, message: `「${term}」写的是「${show(got)}」，台账记的是「${item.value}${item.unit || ""}」，单位对不上`, basis });
      } else if (!sameValue(got.value, want.value)) {
        push({ kind: "number", level: "error", para: b.n, quote, message: `「${term}」写的是「${show(got)}」，台账记的是「${item.value}${item.unit || ""}」，数字不一致`, basis });
      } else if (got.form !== want.form || got.form === "arabic" && got.mult !== want.mult) {
        push({ kind: "number", level: "info", para: b.n, quote, message: `「${term}」的「${show(got)}」与台账「${item.value}${item.unit || ""}」数值一致、写法不同，按文体统一写法`, basis });
      }
    }
  }
  const srcs = sources.filter((s2) => s2 && typeof s2.quote === "string" && s2.quote);
  for (const b of blocks) for (const num2 of numbersIn(b.text)) {
    const term = termBefore(b.text, num2.start);
    if (!term) continue;
    for (const src of srcs) {
      const hit = sourceNumber(src.quote, term);
      if (!hit) continue;
      const other = hit.num;
      if (other.unit && num2.unit && other.unit !== num2.unit) continue;
      if (sameValue(other.value, num2.value)) continue;
      push({
        kind: "number",
        level: "error",
        para: b.n,
        quote: sentenceAround(b.text, num2.start, num2.end),
        message: `「${hit.term}」写的是「${show(num2)}」，来源 ${src.id || ""} 里是「${show(other)}」，数字不一致`,
        basis: clip3(`来源 ${src.id || ""}〔${src.ref || src.path || src.title || ""}〕${src.quote}`, 300)
      });
    }
  }
  return issues;
}
var BUILTIN_NAME_GROUPS = [{ name: "本单位自称", forms: ["我司", "我公司", "本公司"], builtin: true }];
function nameGroups(lexicon = []) {
  const out = [];
  for (const e of lexicon) {
    const full = String(e?.name || "").trim();
    const aliases = (Array.isArray(e?.aliases) ? e.aliases : []).map((a) => String(a || "").trim()).filter(Boolean);
    const forms = [...new Set([full, ...aliases].filter((f) => f.length >= 2))];
    if (forms.length >= 2) out.push({ name: full || forms[0], forms, prefer: full });
  }
  return [...out, ...BUILTIN_NAME_GROUPS];
}
function formHits(text2, forms) {
  const taken = [];
  const hits = new Map(forms.map((f) => [f, []]));
  for (const f of [...forms].sort((a, b) => b.length - a.length)) {
    let i = text2.indexOf(f);
    while (i !== -1) {
      const end = i + f.length;
      if (!taken.some(([a, b]) => i < b && a < end)) {
        taken.push([i, end]);
        hits.get(f).push(i);
      }
      i = text2.indexOf(f, i + 1);
    }
  }
  return hits;
}
function checkNames(body, { lexicon = [] } = {}) {
  const issues = [];
  const blocks = blocksOf(body);
  const groups = nameGroups(lexicon);
  const text2 = String(body || "");
  const stems = /* @__PURE__ */ new Set();
  for (const m of text2.matchAll(/([\u4e00-\u9fa5]{2,16}?)(?:股份)?有限公司/g)) stems.add(m[1]);
  for (const stem of stems) {
    const full = text2.match(new RegExp(`${stem}(?:股份)?有限公司`))?.[0];
    if (full && new RegExp(`${stem}公司`).test(text2.replace(new RegExp(full, "g"), ""))) groups.push({ name: full, forms: [full, `${stem}公司`], prefer: full, auto: true });
  }
  for (const g of groups) {
    const total = new Map(g.forms.map((f) => [f, 0]));
    const where = [];
    for (const b of blocks) {
      const hits = formHits(b.text, g.forms);
      for (const [f, list] of hits) {
        total.set(f, total.get(f) + list.length);
        for (const i of list) where.push({ b, f, i });
      }
    }
    const used = g.forms.filter((f) => total.get(f) > 0);
    if (used.length < 2) continue;
    const major = g.prefer && used.includes(g.prefer) ? g.prefer : [...used].sort((a, b) => total.get(b) - total.get(a))[0];
    const summary = used.map((f) => `「${f}」${total.get(f)} 处`).join("、");
    for (const w of where) {
      if (w.f === major) continue;
      issues.push({
        kind: "name",
        level: "warn",
        para: w.b.n,
        quote: sentenceAround(w.b.text, w.i, w.i + w.f.length),
        message: `「${w.f}」与「${major}」是同一${g.builtin ? "自称" : "对象"}的不同写法（全文 ${summary}），前后统一`,
        basis: g.builtin ? "内置口径：本单位自称" : g.auto ? "自动识别：同一主干的「有限公司」与「公司」" : `口径库：${g.name}`
      });
    }
  }
  return issues;
}
var TABLE_LINE2 = /^\s*\|.*\|\s*$/;
var BULLET_LINE2 = /^\s*[-*+•·]\s+\S/;
var ORDERED_LINE2 = /^\s*\d+[.)]\s+\S/;
var PROGRAM_CHECKERS = [
  { id: "no_table_list", test: (t) => /表格|列表|项目符号|列表符号|分条符号/.test(t) },
  { id: "money_wan_2dp", test: (t) => /万元/.test(t) && /(两|2)\s*位小数/.test(t) },
  { id: "arabic_numbers", test: (t) => /阿拉伯数字/.test(t) },
  { id: "no_first_person", test: (t) => /第一人称|不用.{0,4}我们/.test(t) },
  { id: "no_exclamation", test: (t) => /感叹号|叹号/.test(t) }
];
var checkerFor = (text2) => PROGRAM_CHECKERS.find((c) => c.test(String(text2 || "")))?.id || "";
function runChecker(id, blocks) {
  const hits = [];
  for (const b of blocks) {
    const lines = b.text.split("\n");
    if (id === "no_table_list") {
      for (const line of lines) if (TABLE_LINE2.test(line) || BULLET_LINE2.test(line) || ORDERED_LINE2.test(line)) hits.push({ para: b.n, quote: clip3(line.trim(), 120), what: TABLE_LINE2.test(line) ? "表格行" : "列表符号" });
      continue;
    }
    if (b.heading) continue;
    if (id === "arabic_numbers") {
      for (const n of numbersIn(b.text)) {
        if (n.form !== "chinese") continue;
        if (n.value <= 2 && n.digits.length === 1) continue;
        hits.push({ para: b.n, quote: sentenceAround(b.text, n.start, n.end), what: `「${n.raw}」宜写作「${n.value}${n.unit === "%" ? "%" : ` ${n.unit}`}」` });
      }
    } else if (id === "money_wan_2dp") {
      for (const n of numbersIn(b.text)) {
        if (n.unit !== "元") continue;
        if (n.form === "arabic" && n.mult === "万" && /^\d+(?:,\d{3})*\.\d{2}$/.test(n.digits)) continue;
        hits.push({ para: b.n, quote: sentenceAround(b.text, n.start, n.end), what: `「${n.raw}」应写成「${(n.value / 1e4).toFixed(2)}万元」` });
      }
    } else if (id === "no_first_person") {
      for (const m of b.text.matchAll(/我们|咱们|我(?![国省市区县司局委厅部院校方])/g)) hits.push({ para: b.n, quote: sentenceAround(b.text, m.index, m.index + m[0].length), what: `用了第一人称「${m[0]}」` });
    } else if (id === "no_exclamation") {
      for (const m of b.text.matchAll(/[！!]/g)) hits.push({ para: b.n, quote: sentenceAround(b.text, m.index, m.index + 1), what: "用了感叹号" });
    }
  }
  return hits;
}
function checkStyle(body, rules = []) {
  const blocks = blocksOf(body);
  const issues = [];
  const skipped = [];
  for (const r of rules) {
    if (r?.check !== "program") continue;
    const id = checkerFor(r.text);
    if (!id) {
      skipped.push({ rule_id: String(r.id || ""), text: clip3(r.text, 200), reason: "这条规则的写法程序认不出对应的检查（本期能查：不用表格与列表符号、数字用阿拉伯数字、金额万元两位小数、不用第一人称、不用感叹号）；请人工把关或改为 check: model" });
      continue;
    }
    for (const h of runChecker(id, blocks)) {
      issues.push({ kind: "style", level: r.level === "must" ? "error" : "warn", para: h.para, quote: h.quote, message: `${h.what}，不合规则「${clip3(r.text, 80)}」`, basis: `文体规则 ${r.id}${r.from ? `（${r.from}）` : ""}`, rule_id: String(r.id || "") });
    }
  }
  return { issues, skipped };
}
function runChecks(body, { ledger = [], ledgerFile = "", sources = [], lexicon = [], rules = [] } = {}) {
  const numbers = checkNumbers(body, { ledger, ledgerFile, sources });
  const names = checkNames(body, { lexicon });
  const style = checkStyle(body, rules);
  const tag = (list, p) => list.sort((a, b) => a.para - b.para).map((x, i) => ({ id: `${p}${i + 1}`, ...x }));
  const all = [...numbers, ...names, ...style.issues];
  const counts = { error: all.filter((x) => x.level === "error").length, warn: all.filter((x) => x.level === "warn").length, info: all.filter((x) => x.level === "info").length };
  return { numbers: tag(numbers, "n"), names: tag(names, "m"), style: tag(style.issues, "s"), skipped: style.skipped, counts, passed: counts.error === 0 };
}
var numberKeys = (text2) => numbersIn(text2).map((n) => `${n.value}\0${n.unit}`).sort();
function polishGuard(quote, after, { lexicon = [] } = {}) {
  const a = numberKeys(quote);
  const b = numberKeys(after);
  if (a.join("|") !== b.join("|")) {
    const fmt = (t) => numbersIn(t).map((n) => n.raw).join("、") || "无";
    return { blocked_by: "number_changed", reason: `数字有变：原文「${fmt(quote)}」→ 修改后「${fmt(after)}」` };
  }
  for (const g of nameGroups(lexicon)) {
    const ha = formHits(quote, g.forms);
    const hb = formHits(after, g.forms);
    const diff = g.forms.filter((f) => ha.get(f).length !== hb.get(f).length);
    if (diff.length) return { blocked_by: "name_changed", reason: `专名有变：${diff.map((f) => `「${f}」${ha.get(f).length}→${hb.get(f).length} 处`).join("、")}` };
  }
  return null;
}
function longestCommon(a, b) {
  let best = { len: 0, ai: 0, bi: 0 };
  if (!a || !b) return best;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best.len) best = { len: prev[j], ai: i - prev[j], bi: j - prev[j] };
      diag = tmp;
    }
  }
  return best;
}
var TEXT_MATCH_MIN = 10;
function matchSources(body, sources = []) {
  const blocks = blocksOf(body).filter((b) => !b.heading);
  const rows = [];
  const matched = /* @__PURE__ */ new Set();
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    const sq = String(src.quote || "");
    const ref = String(src.ref || src.path || src.title || "");
    const sid = String(src.id || "");
    const before = rows.length;
    for (const b of blocks) {
      let row = null;
      for (const num2 of numbersIn(b.text)) {
        const term = termBefore(b.text, num2.start);
        if (!term) continue;
        const hit = sourceNumber(sq, term);
        const other = hit?.num;
        if (!other || other.unit && num2.unit && other.unit !== num2.unit) continue;
        const ok = sameValue(other.value, num2.value);
        row = { para: b.n, quote: sentenceAround(b.text, num2.start, num2.end), match: ok ? "number" : "conflict", detail: ok ? `「${hit.term}」${num2.raw} 与来源一致` : `「${hit.term}」正文 ${num2.raw}，来源 ${other.raw}` };
        if (!ok) break;
      }
      if (!row && sq) {
        const lc = longestCommon(b.text.slice(0, 2e3), sq.slice(0, 600));
        if (lc.len >= TEXT_MATCH_MIN) row = { para: b.n, quote: clip3(b.text.slice(lc.ai, lc.ai + lc.len), 120), match: "text", detail: `与来源原文重合 ${lc.len} 字` };
      }
      if (!row && Array.isArray(src.used_in) && src.used_in.includes(b.n)) row = { para: b.n, quote: clip3(b.text, 120), match: "used_in", detail: "来源清单记录用于这一段" };
      if (row) rows.push({ ...row, source_id: sid, ref: clip3(ref, 300), source_quote: clip3(sq, 300) });
    }
    if (rows.length > before) matched.add(sid);
  }
  rows.sort((a, b) => a.para - b.para || a.source_id.localeCompare(b.source_id));
  return { rows, unmatched: sources.filter((s2) => s2 && !matched.has(String(s2.id || ""))).map((s2) => String(s2.id || "")) };
}
function diffBlocks(before, after) {
  const A = blocksOf(before);
  const B = blocksOf(after);
  const n = A.length;
  const m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i2 = n - 1; i2 >= 0; i2--) for (let j2 = m - 1; j2 >= 0; j2--) L[i2][j2] = A[i2].text === B[j2].text ? L[i2 + 1][j2 + 1] + 1 : Math.max(L[i2 + 1][j2], L[i2][j2 + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i].text === B[j].text) {
      ops.push({ op: "=", a: A[i], b: B[j] });
      i++;
      j++;
    } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) {
      ops.push({ op: "+", b: B[j] });
      j++;
    } else {
      ops.push({ op: "-", a: A[i] });
      i++;
    }
  }
  const blocks = [];
  let lastPara = 0;
  for (let k = 0; k < ops.length; ) {
    if (ops[k].op === "=") {
      if (!ops[k].b.heading) lastPara = ops[k].b.n;
      k++;
      continue;
    }
    const run3 = [];
    while (k < ops.length && ops[k].op !== "=") run3.push(ops[k++]);
    const dels = run3.filter((o) => o.op === "-");
    const adds = run3.filter((o) => o.op === "+");
    for (let x = 0; x < Math.max(dels.length, adds.length); x++) {
      const a = dels[x]?.a;
      const b = adds[x]?.b;
      if (a && b) blocks.push({ para: b.heading ? 0 : b.n, kind: "changed", before: a.text, after: b.text });
      else if (b) blocks.push({ para: b.heading ? 0 : b.n, kind: "added", before: "", after: b.text });
      else blocks.push({ para: lastPara, kind: "removed", before: a.text, after: "" });
      if (b && !b.heading) lastPara = b.n;
    }
  }
  return { blocks, stats: { changed: blocks.filter((b) => b.kind === "changed").length, added: blocks.filter((b) => b.kind === "added").length, removed: blocks.filter((b) => b.kind === "removed").length } };
}
function similarity(a, b) {
  const grams = (s2) => {
    const t = String(s2 || "").replace(/[\s，。、；：「」“”‘’（）()《》,.;:!?！？]/g, "");
    const out = /* @__PURE__ */ new Map();
    for (let i = 0; i < t.length - 1; i++) {
      const g = t.slice(i, i + 2);
      out.set(g, (out.get(g) || 0) + 1);
    }
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  const na = [...ga.values()].reduce((x, y) => x + y, 0);
  const nb = [...gb.values()].reduce((x, y) => x + y, 0);
  if (!na || !nb) return 0;
  let common = 0;
  for (const [g, c] of ga) common += Math.min(c, gb.get(g) || 0);
  return 2 * common / (na + nb);
}
var DUP_THRESHOLD = 0.5;
function ruleCandidate({ before = "", after = "", note = "" } = {}) {
  const n = String(note || "").trim();
  if (n) return clip3(n, 500);
  const a = String(before || "").trim();
  const b = String(after || "").trim();
  if (a && b && a.length <= 30 && b.length <= 30) return `用「${b}」，不用「${a}」`;
  if (a && !b) return clip3(`不写「${a}」这类内容`, 500);
  return clip3(`参照领导改法：原「${clip3(a, 80)}」改为「${clip3(b, 80)}」`, 500);
}
function duplicateHints(text2, rules = []) {
  const t = String(text2 || "").trim();
  const out = [];
  for (const r of rules) {
    const rt = String(r?.text || "").trim();
    if (!rt) continue;
    const score = rt.includes(t) || t.includes(rt) ? 1 : similarity(t, rt);
    if (score >= DUP_THRESHOLD) out.push({ rule_id: String(r.id || ""), text: clip3(rt, 200), score: Math.round(score * 100) / 100, ...r.from ? { preset: String(r.from) } : {} });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3);
}

// src/server/ppt.mjs
var PPT_FILES = { yaml: "out/pages.yaml", md: "out/逐页稿.md" };
var OUTLINE_CHUNK_CHARS = 1e4;
var PPT_LIMITS = { pages: 40, bullets: 8, bullet: 160, title: 60, notes: 800 };
var BUILTIN_PPT_RULES = [{ text: "每页要点不超过 6 条", max_bullets: 6 }, { text: "每页标题不超过 30 字", max_title_chars: 30 }];
var str5 = (v) => v === null || v === void 0 ? "" : String(v);
var clip4 = (v, n) => str5(v).replace(/\s+/g, " ").trim().slice(0, n);
function pptSections(body, docTitle = "") {
  const out = [];
  let cur = null;
  const start = (title) => {
    cur = { title, paras: [], lines: [] };
    out.push(cur);
  };
  for (const p of paragraphs(String(body ?? ""))) {
    const first = p.text.split("\n")[0];
    const h = /^(#{1,2})\s+(.*)$/.exec(first);
    if (p.heading && h) {
      start(h[2].trim().slice(0, 100));
      continue;
    }
    if (!p.heading && outlineLevel(first) === 1 && p.text.split("\n").length === 1) {
      start(first.trim().slice(0, 100));
      cur.paras.push(p.n);
      cur.lines.push(`[${p.n}] ${p.text}`);
      continue;
    }
    if (!cur) start(docTitle ? `${docTitle}（开篇）` : "（开篇）");
    if (p.heading) cur.lines.push(`[标题] ${p.text}`);
    else {
      cur.paras.push(p.n);
      cur.lines.push(`[${p.n}] ${p.text}`);
    }
  }
  return out.filter((s2) => s2.paras.length || s2.lines.length).map((s2) => ({ title: s2.title, paras: s2.paras, text: s2.lines.join("\n\n") }));
}
function chunkSections(sections, max = OUTLINE_CHUNK_CHARS) {
  const chunks = [];
  let cur = [];
  let len = 0;
  for (const s2 of sections) {
    if (cur.length && len + s2.text.length > max) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(s2);
    len += s2.text.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}
function outlinePrompt({ title, sections, rules = [], roleNote = "", part = 1, parts = 1 }) {
  return [
    "你负责把一篇已定稿的公文改写成 PPT 逐页稿。",
    roleNote ? `角色说明：${roleNote}` : null,
    `稿件标题：${title}`,
    parts > 1 ? `正文较长，分 ${parts} 次给你，这是第 ${part} 次；只写这一部分的页。` : null,
    "",
    "要求：",
    "1. 只能使用下面正文里写明的事实。不许新增任何数字、日期、人名、单位名、项目名或结论；正文没有的不要写，宁可少写。",
    "2. 每一节写 1 页（内容多时可拆成 2 页）。每页给：title（页标题，不超过 30 字）、bullets（要点，3–6 条，每条一句、不超过 60 字）、notes（讲稿备注，2–4 句口语化说明，同样只用正文事实）、paras（这页内容出自的段号，即正文里的 [n]）。",
    "3. 数字照正文原样写（正文写「3.2万人次」就写「3.2万人次」），不要换算、不要四舍五入。",
    rules.length ? `4. 本文体的 PPT 规则：${rules.map((r) => r.text).join("；")}` : null,
    "",
    '只输出 JSON，不要任何解释或代码围栏，格式：{"pages":[{"title":"…","bullets":["…"],"notes":"…","paras":[1,2]}]}',
    "",
    "正文（[n] 是段号，[标题] 是标题行）：",
    ...sections.map((s2) => `【${s2.title}】
${s2.text}`)
  ].filter((line) => line !== null).join("\n");
}
function parseOutline(text2) {
  let t = str5(text2).trim();
  const fence = t.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const a = t.indexOf("{");
  const b = t.indexOf("[");
  const start = a < 0 ? b : b < 0 ? a : Math.min(a, b);
  if (start < 0) throw new Error("模型输出里没有 JSON 逐页稿");
  const end = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  let v;
  try {
    v = JSON.parse(t.slice(start, end + 1));
  } catch {
    throw new Error("模型输出的逐页稿不是合法 JSON");
  }
  const list = Array.isArray(v) ? v : Array.isArray(v?.pages) ? v.pages : null;
  if (!list) throw new Error("模型输出里没有 pages 列表");
  return list.filter((p) => p && typeof p === "object").map((p) => ({
    title: clip4(p.title, PPT_LIMITS.title),
    bullets: (Array.isArray(p.bullets) ? p.bullets : typeof p.bullets === "string" ? [p.bullets] : []).map((x) => clip4(x, PPT_LIMITS.bullet)).filter(Boolean).slice(0, PPT_LIMITS.bullets),
    notes: clip4(p.notes, PPT_LIMITS.notes),
    paras: (Array.isArray(p.paras) ? p.paras : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 30)
  })).filter((p) => p.title || p.bullets.length);
}
var ORG_RE = /[\u4e00-\u9fa5A-Za-z0-9]{2,24}?(股份有限公司|有限公司|公司|集团|中心|协会|学会|委员会|管委会|组委会|办公室|人民政府|政府|研究院|研究所|大学|学院|学校|银行|博物馆|展览馆|基金会|联盟|医院)/g;
var QUOTED_RE = /《[^》]{1,40}》|「[^」]{1,40}」|“[^”]{1,40}”/g;
var LATIN_RE = /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9-]{1,30}(?![A-Za-z0-9])/g;
var numKey = (n) => `${n.value}\0${n.unit}`;
function factBase(body) {
  const paras = paragraphs(String(body ?? ""));
  const nums = /* @__PURE__ */ new Map();
  for (const p of paras) for (const n of numbersIn(p.text)) if (!nums.has(numKey(n))) nums.set(numKey(n), p.n);
  return { nums, text: String(body ?? ""), paras };
}
var paraOf = (base, s2) => base.paras.find((p) => p.text.includes(s2))?.n ?? 0;
function factsIn(text2, base, { lexicon = [] } = {}) {
  const bad = [];
  const good = [];
  const t = str5(text2);
  for (const n of numbersIn(t)) {
    if (base.nums.has(numKey(n))) good.push({ kind: "number", text: n.raw, para: base.nums.get(numKey(n)) });
    else bad.push({ kind: "number", text: n.raw });
  }
  for (const m of t.matchAll(ORG_RE)) {
    const w = m[0];
    const min = Math.min(w.length, m[1].length + 3);
    let hit = "";
    for (let i = 0; i <= w.length - min && !hit; i++) if (base.text.includes(w.slice(i))) hit = w.slice(i);
    if (hit) good.push({ kind: "name", text: hit, para: paraOf(base, hit) });
    else bad.push({ kind: "name", text: w });
  }
  for (const m of t.matchAll(QUOTED_RE)) {
    const inner = m[0].slice(1, -1);
    if (base.text.includes(inner)) good.push({ kind: "name", text: m[0], para: paraOf(base, inner) });
    else bad.push({ kind: "name", text: m[0] });
  }
  const low = base.text.toLowerCase();
  for (const m of t.matchAll(LATIN_RE)) {
    if (low.includes(m[0].toLowerCase())) good.push({ kind: "name", text: m[0], para: paraOf(base, m[0]) });
    else bad.push({ kind: "name", text: m[0] });
  }
  for (const g of nameGroups(lexicon)) {
    for (const [f, hits] of formHits(t, g.forms)) {
      if (!hits.length) continue;
      if (base.text.includes(f)) good.push({ kind: "name", text: f, para: paraOf(base, f) });
      else bad.push({ kind: "name", text: f });
    }
  }
  return { bad, good };
}
var why = (bad) => bad.map((b) => `${b.kind === "number" ? "数字" : "专名"}「${b.text}」正文里没有`).join("；");
function factCheck(rawPages, body, { lexicon = [] } = {}) {
  const base = factBase(body);
  const maxPara = base.paras.reduce((m, p) => Math.max(m, p.n), 0);
  const removed = [];
  const pages = [];
  rawPages.slice(0, PPT_LIMITS.pages).forEach((p, i) => {
    const page = i + 1;
    const t = factsIn(p.title, base, { lexicon });
    if (t.bad.length) {
      removed.push({ page, field: "title", text: p.title, reason: `${why(t.bad)}，整页删去` });
      return;
    }
    const facts = [...t.good];
    const bullets = [];
    for (const b of p.bullets) {
      const f = factsIn(b, base, { lexicon });
      if (f.bad.length) removed.push({ page, field: "bullet", text: b, reason: why(f.bad) });
      else {
        bullets.push(b);
        facts.push(...f.good);
      }
    }
    const kept = [];
    for (const s2 of str5(p.notes).split(/(?<=[。！？；!?;])/).map((x) => x.trim()).filter(Boolean)) {
      const f = factsIn(s2, base, { lexicon });
      if (f.bad.length) removed.push({ page, field: "notes", text: s2, reason: why(f.bad) });
      else {
        kept.push(s2);
        facts.push(...f.good);
      }
    }
    if (!p.title && !bullets.length) return;
    const seen = /* @__PURE__ */ new Set();
    pages.push({
      no: pages.length + 1,
      title: p.title,
      bullets,
      notes: kept.join(""),
      paras: [...new Set(p.paras.filter((n) => n >= 1 && n <= maxPara))],
      facts: facts.filter((f) => {
        const k = `${f.kind}\0${f.text}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).slice(0, 40)
    });
  });
  const over = rawPages.length - PPT_LIMITS.pages;
  if (over > 0) {
    const rest = rawPages.slice(PPT_LIMITS.pages);
    removed.unshift({ page: PPT_LIMITS.pages + 1, field: "overflow", text: clip4(`第 ${PPT_LIMITS.pages + 1}–${rawPages.length} 页：${rest.map((p) => p.title || "（无标题）").join("、")}`, 800), reason: `只处理前 ${PPT_LIMITS.pages} 页，其余 ${over} 页未生成` });
  }
  return { pages, removed };
}
var NUM = (s2) => Number(String(s2).replace(/[^\d]/g, "")) || 0;
function normalizePptRules(raw) {
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const o = typeof r === "string" ? { text: r } : r && typeof r === "object" ? { ...r } : null;
    if (!o) continue;
    const text2 = clip4(o.text || "", 200);
    if (!text2) continue;
    const rule = { text: text2 };
    for (const k of ["max_pages", "max_bullets", "max_bullet_chars", "max_title_chars"]) if (Number.isInteger(o[k]) && o[k] > 0) rule[k] = o[k];
    if (o.notes_required === true) rule.notes_required = true;
    let m;
    if (!rule.max_pages && (m = /不超过\s*(\d+)\s*页|(\d+)\s*页以内/.exec(text2))) rule.max_pages = NUM(m[1] || m[2]);
    if (!rule.max_bullets && (m = /每页[^，。；]{0,6}?(?:不超过|最多|至多)\s*(\d+)\s*(?:条|点|个要点)/.exec(text2))) rule.max_bullets = NUM(m[1]);
    if (!rule.max_title_chars && (m = /标题[^，。；]{0,6}?(?:不超过|最多)\s*(\d+)\s*字/.exec(text2))) rule.max_title_chars = NUM(m[1]);
    if (!rule.max_bullet_chars && (m = /(?:每条|要点)[^，。；]{0,6}?(?:不超过|最多)\s*(\d+)\s*字/.exec(text2))) rule.max_bullet_chars = NUM(m[1]);
    if (!rule.notes_required && /(讲稿|备注)/.test(text2) && /(每页|必须|都要)/.test(text2)) rule.notes_required = true;
    out.push(rule);
    if (out.length >= 40) break;
  }
  return out;
}
function pptRuleChecks(pages, rules = []) {
  const all = [...rules.map((r) => ({ ...r, source: "preset" })), ...BUILTIN_PPT_RULES.map((r) => ({ ...r, source: "builtin" }))];
  return all.map((r) => {
    const fails = [];
    let known = false;
    if (r.max_pages) {
      known = true;
      if (pages.length > r.max_pages) fails.push(`共 ${pages.length} 页（上限 ${r.max_pages}）`);
    }
    if (r.max_bullets) {
      known = true;
      for (const p of pages) if (p.bullets.length > r.max_bullets) fails.push(`第 ${p.no} 页 ${p.bullets.length} 条要点（上限 ${r.max_bullets}）`);
    }
    if (r.max_title_chars) {
      known = true;
      for (const p of pages) if ([...p.title].length > r.max_title_chars) fails.push(`第 ${p.no} 页标题 ${[...p.title].length} 字（上限 ${r.max_title_chars}）`);
    }
    if (r.max_bullet_chars) {
      known = true;
      for (const p of pages) p.bullets.forEach((b, i) => {
        if ([...b].length > r.max_bullet_chars) fails.push(`第 ${p.no} 页第 ${i + 1} 条 ${[...b].length} 字（上限 ${r.max_bullet_chars}）`);
      });
    }
    if (r.notes_required) {
      known = true;
      for (const p of pages) if (!p.notes) fails.push(`第 ${p.no} 页没有讲稿备注`);
    }
    if (!known) return { rule: r.text, source: r.source, status: "manual", detail: "程序认不出这条规则的检查方式，请人工对照逐页稿" };
    return { rule: r.text, source: r.source, status: fails.length ? "fail" : "pass", detail: fails.length ? fails.slice(0, 10).join("；") : "全部页符合" };
  });
}
function pagesDoc({ doc, bodyHash, model, generatedAt, pages, removed, checks }) {
  return {
    doc_id: doc.id,
    title: doc.title,
    stage: doc.stage,
    frozen_commit: doc.frozen_commit || "",
    body_hash: bodyHash,
    generated_at: generatedAt,
    model: { provider: str5(model?.provider), model: str5(model?.model) },
    note: "逐页稿只含冻结稿里的事实：每页 facts 标出数字与专名出自正文第几段；对不上的已删去并记在 removed。交 PPT Master 生成 PPTX。",
    pages,
    removed,
    checks
  };
}
function outlineMarkdown({ doc, pages, checks }) {
  const lines = [`# ${doc.title}`, "", `> 逐页稿（由冻结稿派生，只含定稿里的事实）。稿件 ${doc.id}${doc.frozen_commit ? ` @ ${doc.frozen_commit.slice(0, 7)}` : ""}；共 ${pages.length} 页。交 PPT Master 生成 PPTX。`, ""];
  for (const p of pages) {
    lines.push("---", "", `## 第 ${p.no} 页 · ${p.title}`, "");
    for (const b of p.bullets) lines.push(`- ${b}`);
    if (p.notes) lines.push("", `讲稿：${p.notes}`);
    if (p.paras.length) lines.push("", `出处：正文第 ${p.paras.join("、")} 段`);
    lines.push("");
  }
  const fails = checks.filter((c) => c.status !== "pass");
  if (fails.length) lines.push("---", "", "## PPT 规则检查（未通过 / 需人工对照）", "", ...fails.map((c) => `- ${c.status === "fail" ? "未通过" : "需人工对照"}：${c.rule}——${c.detail}`), "");
  return lines.join("\n");
}

// src/server/index.mjs
import { mkdir as mkdirP, writeFile as writeRawFile, rename as renameFile } from "node:fs/promises";

// src/server/review.mjs
var import_yaml7 = __toESM(require_dist(), 1);
import { readFile as readFile9, writeFile as writeFile6, rename as rename5, readdir as readdir7, mkdir as mkdir8 } from "node:fs/promises";
import { existsSync as existsSync7 } from "node:fs";
import { join as join9 } from "node:path";
import { createHash as createHash4 } from "node:crypto";
var GATES = ["verify", "polish", "check"];
var GATE_LABEL = { verify: "核实", polish: "润色", check: "校验" };
var SEVERITIES = ["high", "medium", "low"];
var ISSUE_STATUS = ["open", "ack", "resolved"];
var LEDGER_DIR = "ledger";
var LEXICON_DIR = "lexicon";
var LEDGER_MAX = 200;
var REVIEW_MAX_ISSUES = 100;
var VERIFY_BUDGET = { rules: 2e3, ledger: 2e3, sources: 4e3 };
var REVIEW_MARK = {
  stage: "【不在核实阶段，清单未提交】",
  session: "【不是本稿的核实会话，清单未提交】",
  stale: "【正文已变化，清单未提交】",
  frozen: "【已定稿，清单未提交】"
};
var isObj4 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var str6 = (v) => v === null || v === void 0 ? "" : String(v);
var clip5 = (v, n) => str6(v).slice(0, n);
var nowIso2 = () => (/* @__PURE__ */ new Date()).toISOString();
async function writeAtomic5(file, content) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile6(tmp, content, "utf8");
  await rename5(tmp, file);
}
async function readYaml(file) {
  if (!existsSync7(file)) return { exists: false, value: null, ok: true };
  try {
    return { exists: true, value: import_yaml7.default.parse(await readFile9(file, "utf8")), ok: true };
  } catch {
    return { exists: true, value: null, ok: false };
  }
}
function gateView(meta, bodyHash) {
  const gates = isObj4(meta?.gates) ? meta.gates : {};
  const out = {};
  for (const g of GATES) {
    const rec = isObj4(gates[g]) ? gates[g] : {};
    const passedAt = str6(rec.passed_at);
    const hash = str6(rec.body_hash);
    out[g] = { state: !passedAt || !hash ? "none" : hash === bodyHash ? "valid" : "stale", passed_at: passedAt, body_hash: hash };
  }
  return out;
}
async function requiredGates(repo, presetId) {
  const out = { verify: false, polish: false, check: false };
  const chain = [];
  let id = presetId || BLANK_ID;
  for (let i = 0; i < 10 && id && PRESET_ID_RE.test(id) && !chain.includes(id); i++) {
    chain.push(id);
    const { value } = await readYaml(join9(repo.root, PRESETS_DIR, id, "preset.yaml"));
    if (!isObj4(value)) break;
    if (isObj4(value.gates)) {
      for (const g of GATES) if (value.gates[g] !== void 0 && out[`_${g}`] === void 0) out[`_${g}`] = value.gates[g] === "required";
    }
    id = typeof value.extends === "string" ? value.extends : "";
  }
  for (const g of GATES) {
    if (out[`_${g}`] !== void 0) out[g] = out[`_${g}`];
    delete out[`_${g}`];
  }
  return out;
}
var GATES_BEFORE = { draft: [], verify: [], polish: ["verify"], frozen: ["verify", "polish", "check"] };
function missingGates(to, view, required) {
  return (GATES_BEFORE[to] || []).filter((g) => required[g] && view[g].state !== "valid").map((g) => ({ gate: g, state: view[g].state }));
}
function missingText(to, missing) {
  const what = { polish: "进入「润色」", frozen: "定稿" }[to] || `进入「${to}」`;
  return `还不能${what}：${missing.map((m) => `${GATE_LABEL[m.gate]}闸门${m.state === "stale" ? "已作废（正文在通过之后改过），需重过" : "还没通过"}`).join("；")}。这几道闸是本稿文体预设要求必过的（preset.yaml 的 gates）`;
}
var ISSUE_VIA = ["no_tools"];
function normalizeIssue(i, n) {
  const severity = SEVERITIES.includes(i?.severity) ? i.severity : "medium";
  return {
    id: clip5(i?.id, 20) || `v${n}`,
    para: Number.isInteger(i?.para) && i.para >= 0 ? i.para : 0,
    quote: clip5(i?.quote, 300),
    issue: clip5(i?.issue, 1e3),
    basis: clip5(i?.basis, 500),
    severity,
    status: ISSUE_STATUS.includes(i?.status) ? i.status : "open",
    located: i?.located !== false,
    ...i?.status_at ? { status_at: clip5(i.status_at, 40) } : {},
    // #55 这条来自无工具核实（页面解析回复里的 gongwen-review 代码块，经 verify.submit_text 交上来）；工具交的与旧清单省略。
    ...ISSUE_VIA.includes(i?.via) ? { via: i.via } : {}
  };
}
function normalizeReview(r) {
  const by = isObj4(r?.by) ? { role: clip5(r.by.role, 40), agent: clip5(r.by.agent, 40), provider: clip5(r.by.provider, 200), model: clip5(r.by.model, 200) } : null;
  return {
    round: Number(r?.round) || 1,
    body_hash: clip5(r?.body_hash, 64),
    session_id: clip5(r?.session_id, 200),
    created_at: clip5(r?.created_at, 40),
    summary: clip5(r?.summary, 2e3),
    ...by ? { by } : {},
    issues: (Array.isArray(r?.issues) ? r.issues : []).slice(0, REVIEW_MAX_ISSUES).map((i, k) => normalizeIssue(i, k + 1))
  };
}
async function readReviews(repo, id) {
  const dir = join9(repo.dirOf(id), "review");
  let names = [];
  try {
    names = (await readdir7(dir)).filter((n) => /^\d{3,}\.yaml$/.test(n)).sort();
  } catch {
    names = [];
  }
  const out = [];
  for (const name of names) {
    try {
      out.push(normalizeReview(import_yaml7.default.parse(await readFile9(join9(dir, name), "utf8"))));
    } catch {
    }
  }
  return out.sort((a, b) => a.round - b.round);
}
async function writeReview(repo, id, review) {
  const dir = join9(repo.dirOf(id), "review");
  await mkdir8(dir, { recursive: true });
  await writeAtomic5(join9(dir, `${String(review.round).padStart(3, "0")}.yaml`), import_yaml7.default.stringify(review));
}
var tokenHash = (token) => createHash4("sha256").update(String(token), "utf8").digest("hex");
async function submitReview(repo, id, { base_hash, issues, summary = "", sessionId = "", by = null, token = "", via = "" }) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    if (meta.stage === "frozen" || meta.stage === "archived") return { error: "stage_forbidden", message: `${REVIEW_MARK.frozen}本稿已定稿，不再核实。` };
    if (meta.stage !== "verify") return { error: "stage_forbidden", message: `${REVIEW_MARK.stage}本稿当前阶段是「${str6(meta.stage)}」，核实清单只在核实阶段提交。请在写作台点「开核实」。` };
    if (sessionId && str6(meta.verify_session_id) && sessionId !== str6(meta.verify_session_id)) return { error: "session_mismatch", message: `${REVIEW_MARK.session}核实清单只由本稿的独立核实会话提交，起草对话不写清单。` };
    if (!str6(meta.verify_token_sha256) || tokenHash(token) !== str6(meta.verify_token_sha256)) return { error: "session_mismatch", message: `${REVIEW_MARK.session}核实清单只由「开核实」新建的核实会话提交（核实令牌对不上），起草对话不写清单。` };
    const body = await repo.readBody(id);
    const hash = sha256(body);
    if (base_hash !== hash) return { error: "stale_base", message: `${REVIEW_MARK.stale}正文在核实读取之后又改过，这份清单要按最新正文重新核。`, body_hash: hash };
    const prev = await readReviews(repo, id);
    const review = normalizeReview({
      round: (prev.at(-1)?.round || 0) + 1,
      body_hash: hash,
      session_id: sessionId || str6(meta.verify_session_id),
      created_at: nowIso2(),
      summary,
      by,
      issues: issues.map((i, k) => {
        const at = i.quote ? relocate(body, i.quote, i.para) : { error: "anchor_not_found" };
        return { id: `v${k + 1}`, para: at.error ? i.para : at.para, quote: i.quote, issue: i.issue, basis: i.basis || "", severity: i.severity, status: "open", located: !at.error, ...via ? { via } : {} };
      })
    });
    await writeReview(repo, id, review);
    const commit = await repo.commit([repo.relOf(id)], `核实清单：${str6(meta.title)} 第 ${review.round} 份（${review.issues.length} 条）`);
    return { round: review.round, count: review.issues.length, commit, review };
  });
}
async function ackIssues(repo, id, roundNo, issueIds, status) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    if (meta.stage === "frozen" || meta.stage === "archived") throw new DeskError("frozen", "本稿已定稿，核实清单不再改动");
    const list = await readReviews(repo, id);
    const review = list.find((r) => r.round === roundNo);
    if (!review) throw new DeskError("not_found", `第 ${roundNo} 份核实清单不存在`);
    const at = nowIso2();
    for (const iid of issueIds) {
      const it = review.issues.find((i) => i.id === iid);
      if (!it) throw new DeskError("not_found", `清单条目 ${iid} 不存在`);
      it.status = status;
      it.status_at = at;
    }
    await writeReview(repo, id, review);
    const commit = await repo.commit([repo.relOf(id)], `核实清单处理：${str6(meta.title)} 第 ${roundNo} 份 ${issueIds.join(",")} → ${status}`);
    return { review, commit };
  });
}
async function passGate(repo, id, gate, { passed = true, rounds = null, bodyHash = "", beforeCommit = null } = {}) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    if (meta.stage === "frozen" || meta.stage === "archived") throw new DeskError("frozen", "本稿已定稿，闸门不再变动");
    const body = await repo.readBody(id);
    const hash = sha256(body);
    if (bodyHash && bodyHash !== hash) throw new DeskError("stale_base", "校验期间正文又改过，这次结果没有记为闸门；请重新运行校验");
    if (beforeCommit) await beforeCommit();
    if (gate === "verify") {
      const latest = (await readReviews(repo, id)).filter((r) => r.body_hash === hash).at(-1);
      if (!latest) throw new DeskError("gate_blocked", "没有按当前正文做的核实清单：正文在核实之后改过，或还没核实。请先点「开核实」");
      const open = latest.issues.filter((i) => i.severity === "high" && i.status === "open");
      if (open.length) throw new DeskError("gate_blocked", `核实清单第 ${latest.round} 份还有 ${open.length} 条「严重」问题没处理（${open.map((i) => i.id).join("、")}）`);
    }
    if (gate === "polish") {
      if (meta.stage !== "polish") throw new DeskError("gate_blocked", "「润色完成」只在润色阶段可点");
      const pending = (rounds || []).reduce((n, r) => n + r.items.filter((i) => i.status === "pending").length, 0);
      if (pending) throw new DeskError("gate_blocked", `还有 ${pending} 条修改待处理`);
      if (gateView(meta, hash).check.state !== "valid") throw new DeskError("gate_blocked", "润色要先过校验：请先点「运行校验」，没有「错误」级问题后再点「润色完成」");
    }
    meta.gates = isObj4(meta.gates) ? meta.gates : {};
    meta.gates[gate] = passed ? { passed_at: nowIso2(), body_hash: hash } : { passed_at: null, body_hash: null };
    meta.updated_at = nowIso2();
    await writeAtomic5(join9(repo.dirOf(id), "meta.yaml"), import_yaml7.default.stringify(meta));
    const commit = await repo.commit([repo.relOf(id)], passed ? `闸门通过：${str6(meta.title)} · ${GATE_LABEL[gate]}` : `闸门未过：${str6(meta.title)} · ${GATE_LABEL[gate]}`);
    return { gates: gateView(meta, hash), commit, body_hash: hash };
  });
}
var ledgerFileOf = (meta) => `${LEDGER_DIR}/${str6(meta?.project).trim() ? slugify(meta.project) : "common"}.yaml`;
function normalizeLedgerItem(raw) {
  if (!isObj4(raw)) return null;
  const key = clip5(str6(raw.key).trim(), 60);
  if (!key) return null;
  const out = { key, value: clip5(str6(raw.value).trim(), 40), unit: clip5(str6(raw.unit).trim(), 20), source_ref: clip5(str6(raw.source_ref).trim(), 300), note: clip5(str6(raw.note).trim(), 300) };
  const aliases = (Array.isArray(raw.aliases) ? raw.aliases : []).map((a) => clip5(str6(a).trim(), 60)).filter(Boolean).slice(0, 10);
  if (aliases.length) out.aliases = aliases;
  if (raw.confirmed_at) out.confirmed_at = clip5(raw.confirmed_at, 40);
  return out;
}
async function readLedger(repo, meta) {
  const file = ledgerFileOf(meta);
  const got = await readYaml(join9(repo.root, file));
  if (!got.exists) return { file, items: [], exists: false };
  const list = isObj4(got.value) ? got.value.items : Array.isArray(got.value) ? got.value : got.value === null && got.ok ? [] : void 0;
  if (!got.ok || !Array.isArray(list)) return { file, items: [], exists: true, problem: `${file} 无法解析（应为 items 列表），本次没有用台账` };
  return { file, items: list.map(normalizeLedgerItem).filter(Boolean).slice(0, LEDGER_MAX), exists: true };
}
async function saveLedger(repo, meta, items, { numberOf }) {
  const file = ledgerFileOf(meta);
  const norm = [];
  const problems = [];
  const keys = /* @__PURE__ */ new Set();
  for (const raw of items) {
    const it = normalizeLedgerItem(raw);
    if (!it) {
      problems.push("有一项没填名目");
      continue;
    }
    if (keys.has(it.key)) {
      problems.push(`名目「${it.key}」重复`);
      continue;
    }
    keys.add(it.key);
    if (!numberOf(it)) problems.push(`「${it.key}」的数值「${it.value}${it.unit}」读不成一个数字`);
    norm.push(it);
  }
  if (norm.length > LEDGER_MAX) problems.push(`台账最多 ${LEDGER_MAX} 项`);
  if (problems.length) throw new DeskError("invalid_input", `台账没有保存：${problems.join("；")}`);
  return repo.exclusive(async () => {
    const abs = join9(repo.root, file);
    await mkdir8(join9(repo.root, LEDGER_DIR), { recursive: true });
    let doc;
    if (existsSync7(abs)) {
      try {
        doc = import_yaml7.default.parseDocument(await readFile9(abs, "utf8"));
      } catch {
        doc = null;
      }
      if (!doc || doc.errors?.length || doc.contents !== null && !import_yaml7.default.isMap(doc.contents)) throw new DeskError("invalid_input", `${file} 不是合法的台账 YAML（应为带 items 列表的映射），请先手工修好；本次没有改动`);
    } else doc = import_yaml7.default.parseDocument("# 数据台账（设计文档 §13 建议一）：关键数字集中登记，核实与自动校验据此对账。\nitems: []\n");
    const old = doc.toJS()?.items;
    const oldBy = new Map((Array.isArray(old) ? old : []).filter(isObj4).map((o) => [str6(o.key).trim(), o]));
    const merged = norm.map((it) => ({ ...oldBy.get(it.key) || {}, ...it }));
    doc.set("items", doc.createNode(merged));
    await writeAtomic5(abs, doc.toString());
    const commit = await repo.commit([LEDGER_DIR], `数据台账：${file}（${norm.length} 项）`);
    return { file, items: norm, commit };
  });
}
async function readLexicon(repo) {
  const dir = join9(repo.root, LEXICON_DIR);
  const out = [];
  const problems = [];
  let names = [];
  try {
    names = (await readdir7(dir)).filter((n) => /\.ya?ml$/.test(n)).sort();
  } catch {
    return { names: out, problems };
  }
  for (const n of names) {
    const got = await readYaml(join9(dir, n));
    const list = Array.isArray(got.value) ? got.value : isObj4(got.value) && Array.isArray(got.value.names) ? got.value.names : null;
    if (!got.ok || !list) {
      problems.push(`${LEXICON_DIR}/${n} 读不出专名列表，已跳过`);
      continue;
    }
    for (const e of list) if (isObj4(e) && str6(e.name).trim()) out.push({ name: clip5(str6(e.name).trim(), 60), aliases: (Array.isArray(e.aliases) ? e.aliases : []).map((a) => clip5(str6(a).trim(), 60)).filter(Boolean).slice(0, 20) });
  }
  return { names: out.slice(0, 200), problems };
}
async function writeCheck(repo, id, result) {
  const dir = join9(repo.dirOf(id), "review");
  await mkdir8(dir, { recursive: true });
  await writeAtomic5(join9(dir, "check.yaml"), import_yaml7.default.stringify(result));
}
async function readCheck(repo, id) {
  const got = await readYaml(join9(repo.dirOf(id), "review", "check.yaml"));
  return isObj4(got.value) ? got.value : null;
}
var OPINION_STATUS = ["open", "adopted", "dismissed"];
function normalizeOpinion(o, n) {
  const c = isObj4(o?.candidate) ? o.candidate : {};
  return {
    id: clip5(o?.id, 20) || `o${n}`,
    para: Number.isInteger(o?.para) && o.para >= 0 ? o.para : 0,
    before: clip5(o?.before, 2e3),
    after: clip5(o?.after, 2e3),
    note: clip5(o?.note, 500),
    created_at: clip5(o?.created_at, 40),
    status: OPINION_STATUS.includes(o?.status) ? o.status : "open",
    candidate: { text: clip5(c.text, 500), level: c.level === "must" ? "must" : "should", check: c.check === "program" ? "program" : "model" },
    dup: (Array.isArray(o?.dup) ? o.dup : []).filter(isObj4).slice(0, 3).map((d) => ({ rule_id: clip5(d.rule_id, 40), text: clip5(d.text, 200), score: Number(d.score) || 0, ...d.preset ? { preset: clip5(d.preset, 40) } : {} })),
    ...isObj4(o?.adopted) ? { adopted: { preset: clip5(o.adopted.preset, 40), rule_id: clip5(o.adopted.rule_id, 40), commit: clip5(o.adopted.commit, 64), at: clip5(o.adopted.at, 40) } } : {}
  };
}
async function readOpinions(repo, id) {
  const got = await readYaml(join9(repo.dirOf(id), "review", "opinions.yaml"));
  if (!got.exists) return { items: [] };
  if (!got.ok || got.value !== null && !Array.isArray(got.value)) return { items: [], problem: "review/opinions.yaml 无法解析（应为列表），没有改动它" };
  return { items: (got.value || []).map((o, k) => normalizeOpinion(o, k + 1)) };
}
async function updateOpinions(repo, id, message, fn) {
  return repo.exclusive(async () => {
    const meta = await repo.readMeta(id);
    const cur = await readOpinions(repo, id);
    if (cur.problem) throw new DeskError("invalid_input", cur.problem);
    const items = await fn(cur.items, meta);
    const dir = join9(repo.dirOf(id), "review");
    await mkdir8(dir, { recursive: true });
    await writeAtomic5(join9(dir, "opinions.yaml"), import_yaml7.default.stringify(items));
    const commit = await repo.commit([repo.relOf(id)], `${message}：${str6(meta.title)}`);
    return { items, commit };
  });
}
async function appendPresetRule(repo, presetId, { text: text2, level, check }) {
  if (!PRESET_ID_RE.test(presetId)) throw new DeskError("invalid_input", `文体预设 ID 不合法：${presetId}`);
  return repo.exclusive(async () => {
    const file = join9(repo.root, PRESETS_DIR, presetId, "preset.yaml");
    if (!existsSync7(file)) throw new DeskError("not_found", `找不到文体预设「${presetId}」`);
    let doc;
    try {
      doc = import_yaml7.default.parseDocument(await readFile9(file, "utf8"));
    } catch {
      doc = null;
    }
    if (!doc || doc.errors?.length || !import_yaml7.default.isMap(doc.contents)) throw new DeskError("invalid_input", `${PRESETS_DIR}/${presetId}/preset.yaml 不是合法的 YAML，请先手工修好；本次没有改动`);
    const rules = doc.get("rules");
    if (rules !== void 0 && rules !== null && !import_yaml7.default.isSeq(rules)) throw new DeskError("invalid_input", `${PRESETS_DIR}/${presetId}/preset.yaml 的 rules 不是列表，请先手工修好；本次没有改动`);
    const ids = new Set((doc.toJS().rules || []).map((r) => str6(r?.id)));
    let n = 1;
    while (ids.has(`op-${n}`)) n++;
    const rule = { id: `op-${n}`, text: clip5(text2, 500), level: level === "must" ? "must" : "should", check: check === "program" ? "program" : "model", basis: [{ sample: "", at: "领导意见", quote: clip5(text2, 300) }] };
    if (import_yaml7.default.isSeq(rules)) rules.add(doc.createNode(rule));
    else doc.set("rules", doc.createNode([rule]));
    await writeAtomic5(file, doc.toString());
    const commit = await repo.commit([`${PRESETS_DIR}/${presetId}`], `领导意见加入文体规则：${presetId} · ${rule.id}`);
    return { rule_id: rule.id, commit };
  });
}
var cut = (text2, max, what) => text2.length <= max ? text2 : `${text2.slice(0, max)}
……（${what}超出 ${max} 字，以下略）`;
function verifyInstructions({ meta, body, bodyHash, token = "", sources = [], ledger = { file: "", items: [] }, rules = [], getTool = TOOL_NAMES.get, submitTool = TOOL_NAMES.review, searchTool = TOOL_NAMES.search, bookkeeping = [], noTools = false }) {
  if (noTools) return verifyInstructionsNoTools({ meta, body, bodyHash, token, sources, ledger, rules, bookkeeping });
  const get = toolRef(getTool), submit = toolRef(submitTool), search = toolRef(searchTool);
  const head = [
    "你是「公文写作台」的核实者，在一条独立的核实会话里工作，只核这一篇稿；起草对话的内容你看不到，也不需要。",
    `本稿 ID：${meta.id}`,
    `标题：${str6(meta.title)}`,
    `body_hash：${bodyHash}`,
    `verify_token：${token}`,
    "",
    "规则：",
    `0. 认工具：${toolNameRule([getTool, submitTool, searchTool])}`,
    `1. 只出问题清单，不改稿：不调用${toolRef(TOOL_NAMES.propose)}，不在回复里给改写稿。核实阶段任何修改都会被拒绝。`,
    `2. 逐段核对正文里的事实、数字、人名单位名、口径与引用。依据只能来自下面的「来源清单」「数据台账」，或用${get}、${search}查到的内容；找不到出处的说法记为「无出处」，不要自己补事实。`,
    `3. 核完调用一次${submit}：doc_id 填本稿 ID，base_hash 填上面的 body_hash，verify_token 原样填上面的 verify_token，issues 每条给 para（段号，即 [n]；标题为 0）、quote（逐字照抄正文里有问题的原文）、issue（问题是什么）、basis（依据：来源编号与原文、台账名目，或「无出处」）、severity（high 严重 / medium 一般 / low 提示）。没有问题也调用一次，issues 为空数组。`,
    `4. ${submit}返回的文字以【…清单未提交】开头时清单没写进去：${REVIEW_MARK.stale} → 重新调用读稿工具按最新正文再核；${REVIEW_MARK.stage} 或 ${REVIEW_MARK.session} 或 ${REVIEW_MARK.frozen} → 停止，告诉用户原因。`,
    "5. 回复用两三句话说清核了什么、发现几处问题，不复述整份清单。",
    `6. 只用写作台的三个工具：${get}、${submit}、${search}。不要调用 ${bookkeeping.join("、") || "宿主任务"} 等工具，不要建任务、记目标或写计划。`
  ].join("\n");
  const { rulesText, ledgerText, sourcesText } = verifyBlocks({ sources, ledger, rules });
  const fixed = [head, rulesText, ledgerText, sourcesText].join("\n\n");
  const room = Math.max(0, INSTRUCTIONS_MAX - fixed.length - 200);
  const nb = String(body || "").trim() ? numbered(body) : "（正文为空）";
  const bodyText = nb.length <= room ? `【正文】（带段号）
${nb}` : `【正文】（带段号；超出本指令篇幅，以下只列前 ${room} 字，完整正文用读稿工具读）
${nb.slice(0, room)}
……`;
  const out = [head, bodyText, sourcesText, ledgerText, rulesText].join("\n\n");
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - 1)}…` : out;
}
function verifyBlocks({ sources, ledger, rules }) {
  const mustRules = rules.filter((r) => r.level === "must");
  const rulesText = mustRules.length ? cut(["【文体硬规则】（正文必须遵守，违反的列入清单）", ...mustRules.map((r) => `- ${r.id}：${r.text}`)].join("\n"), VERIFY_BUDGET.rules, "硬规则") : "【文体硬规则】本文体没有「必须」级规则。";
  const ledgerText = ledger.items?.length ? cut([`【数据台账】${ledger.file}（核对正文数字以此为准）`, ...ledger.items.map((i) => `- ${i.key}：${i.value}${i.unit}${i.source_ref ? `（出处：${i.source_ref}）` : ""}${i.note ? `；${i.note}` : ""}`)].join("\n"), VERIFY_BUDGET.ledger, "台账") : "【数据台账】本稿没有登记台账。";
  const srcList = sources.filter(isObj4);
  const sourcesText = srcList.length ? cut(["【来源清单】本稿 sources.yaml（起草时实际带入的资料）", ...srcList.map((s2) => `- ${str6(s2.id)}〔${str6(s2.ref || s2.path || s2.title)}〕${str6(s2.quote)}`)].join("\n"), VERIFY_BUDGET.sources, "来源清单") : "【来源清单】本稿还没有来源记录：正文里的事实与数字都没有登记出处，核实时如实标出。";
  return { rulesText, ledgerText, sourcesText };
}
var VERIFY_NO_TOOLS_LEAD = "本轮宿主没有给你任何工具（读稿、交清单、检索都没有），正文已随本指令下发（见【正文】）：不要去找工具，不要说你做不到，直接按下面的规则核实，清单写在回复里的代码块中。";
var VERIFY_NO_SEARCH_RULE = "本轮没有检索工具，只用下面已给的来源清单、数据台账与正文；不要声称查过网页、资料库或其他文件。";
function verifyInstructionsNoTools({ meta, body, bodyHash, token, sources, ledger, rules, bookkeeping }) {
  const fence = "```";
  const head = [
    "你是「公文写作台」的核实者，在一条独立的核实会话里工作，只核这一篇稿；起草对话的内容你看不到，也不需要。",
    `本稿 ID：${meta.id}`,
    `标题：${str6(meta.title)}`,
    `body_hash：${bodyHash}`,
    `verify_token：${token}`,
    "",
    VERIFY_NO_TOOLS_LEAD,
    "",
    "规则：",
    `1. 只出问题清单，不改稿：不要输出 ${CHANGES_FENCE} 代码块，不在回复里给改写稿。核实阶段任何修改都会被拒绝。`,
    `2. 逐段核对【正文】里的事实、数字、人名单位名、口径与引用。依据只能来自下面的「来源清单」「数据台账」与【正文】本身。${VERIFY_NO_SEARCH_RULE}找不到出处的说法记为「无出处」，不要自己补事实。`,
    `3. 核完在回复里写一个围栏代码块交清单：第一行单独写 ${fence}${REVIEW_FENCE}，最后一行单独写 ${fence}，中间是一个 JSON 对象：{"verify_token": "原样抄上面的 verify_token", "summary": "一两句小结", "issues": [{"para": 段号, "quote": "逐字照抄正文里有问题的原文", "issue": "问题是什么", "basis": "依据：来源编号与原文、台账名目，或「无出处」", "severity": "high 或 medium 或 low"}]}。para 用【正文】里的 [n]，标题为 0；quote 不带前面的 [n]，说不出具体原文就写空字符串；severity：high 严重 / medium 一般 / low 提示。没有问题也写这个代码块，issues 为空数组。整份清单只写一个代码块；代码块写错，这份清单一条都不会交上去。`,
    "4. 代码块之外用两三句话说清核了什么、发现几处问题，不复述整份清单。",
    `5. 本轮不要调用任何工具。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${bookkeeping.join("、") || "宿主任务"} 等工具，不要建任务、记目标或写计划。`
  ].join("\n");
  const { rulesText, ledgerText, sourcesText } = verifyBlocks({ sources, ledger, rules });
  const fixed = [head, rulesText, ledgerText, sourcesText].join("\n\n");
  const room = Math.max(0, INSTRUCTIONS_MAX - fixed.length - 200);
  const bodyText = noToolsBody(String(body || ""), room, "列问题").text;
  const out = [head, bodyText, sourcesText, ledgerText, rulesText].join("\n\n");
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - 1)}…` : out;
}
function opinionDupes(text2, rules, others, dupeHints) {
  return dupeHints(text2, [...rules, ...others.filter((o) => o.status === "open" && o.candidate.text).map((o) => ({ id: o.id, text: o.candidate.text, from: "待定候选" }))]);
}

// src/server/index.mjs
var import_yaml8 = __toESM(require_dist(), 1);
import { readFile as readRaw } from "node:fs/promises";
import { existsSync as existsSync8 } from "node:fs";
var contract = assertContracts(plugin_default);
var TASK_TTL_MS = 10 * 60 * 1e3;
var TASK_MAX = 50;
var REWRITE_AGENT = "ekko";
var RPC25_LABEL = { "verify.start": "开核实", "verify.submit_text": "交核实清单", "verify.get": "读取核实台", "verify.ack": "处理清单", "gate.pass": "过闸", "check.run": "校验", "doc.diff": "对比上一版", "verify.sources": "对照来源", "ledger.get": "读取台账", "ledger.save": "保存台账", "opinion.list": "读取领导意见", "opinion.add": "记录领导意见", "opinion.adopt": "加入文体规则", "opinion.dismiss": "不采纳" };
var HOST_BOOKKEEPING_TOOLS = ["list_session_tasks", "update_session_tasks", "update_plan"];
var ATTACHMENT_RULE = "图片附件已随消息直接给你，不要再调用 view_image 或任何图片读取工具。随消息附带的 file 附件，以及「附件已存入稿件目录」提示给出的路径（Word、PDF 等已转成 .md，读 .md 那个），用 read_file 读；这是第 7 条的唯一例外，除此之外不读任何文件，也不改任何文件。提示说某个文件暂时读不了时，照实告诉用户，不要设法去读原件。";
var NO_TOOLS_HEAD_LIMITS = { brief: 4e3, note: 2e3 };
var NO_TOOLS_CUT_NOTE = `（运行指令超出 20000 字，已截短；${NO_TOOLS_FULL_HINT}）`;
var clipField = (text2, n, what) => n && text2.length > n ? `${text2.slice(0, n)}…（${what}过长，只给了前 ${n} 字）` : text2;
function instructionHead(meta, role, frozen, limits = null) {
  return [
    "你在「公文写作台」里协助修改一篇公文稿。本次运行只为这一篇稿服务。",
    `本稿 ID：${meta.id}`,
    `标题：${meta.title}`,
    `当前阶段：${meta.stage}`,
    meta.brief ? `起稿要求：${clipField(String(meta.brief), limits?.brief, "起稿要求")}` : "",
    role ? `当前角色：${role.label}${role.permission === "propose" ? "" : "（只读：本角色不提交修改，只给意见和问题清单）"}` : "",
    role?.note ? `角色说明：${clipField(String(role.note), limits?.note, "角色说明")}` : "",
    meta.forked_from ? `本稿是以定稿 ${meta.forked_from} 为底另起的新稿，正文是那份定稿的全文；按用户这次的要求在本稿上改。` : "",
    frozen ? `本稿已定稿冻结：正文锁定，不能再提修改。${FROZEN_WAY_ON}。用户要改稿时，直接这样告诉用户；不要提「解冻」，不要建议改阶段或绕过。` : ""
  ];
}
function imageRule(images) {
  const have = (images || []).slice(0, 40);
  return `插图：正文可以带图片，图片文件必须先在本稿的 assets/ 里。本稿现有图片：${have.length ? have.join("、") : "还没有"}。要插图，就在修改的 after 里让图片单独占一行，写成 ![图片说明](assets/文件名)，前后各空一行；需要图注（如「图1 门票售罄情况」）就在图片下面另起一段写。只能引用上面列出的、或本轮消息里写明「图片已存入本稿」的路径，不要编文件名，不要写网址或别的目录。用户想放的图不在其中时，请他把图片直接附在对话里发来（会自动存进 assets/ 并告诉你路径），或点稿纸工具条上的「插图」；不要说写作台插不了图。`;
}
function chatInstructions(meta, role = null, opts = {}) {
  if (opts?.noTools) return noToolsInstructions(meta, role, opts.noTools.body ?? "", opts.images);
  const frozen = meta.stage === "frozen" || meta.stage === "archived";
  const get = toolRef(TOOL_NAMES.get), propose = toolRef(TOOL_NAMES.propose), search = toolRef(TOOL_NAMES.search);
  return [
    ...instructionHead(meta, role, frozen),
    "",
    "规则：",
    `0. 认工具：${toolNameRule([TOOL_NAMES.get, TOOL_NAMES.propose, TOOL_NAMES.search])}`,
    `1. 正文只有一份。先调用写作台的${get}（doc_id 填本稿 ID）读取带段号的正文和 body_hash。`,
    `2. 任何对正文的改动都必须通过${propose}提交为「修改」：每条给 para（段号，即读稿工具返回里的 [n]；标题行标为 [标题]、不计段号，引用标题里的原文时 para 填 0）、quote（要替换的原文，逐字照抄正文）、after（修改后文本）、reason（一句话理由）。正文为空或要新增段落时，quote 填空字符串表示在文末追加。`,
    "3. 不要在回复里输出整篇改写稿；提交修改后用一两句话说明改了什么，由用户在修改条上逐条接受或拒绝。",
    // #8: the host passes the model only the tool's text, never `error`/`data`, so recognise refusals by their marker.
    `4. ${propose}返回的文字以【…修改未提交】开头时，这轮修改没有提交，按开头标记处理：${REFUSAL_MARK.frozen} → 不再提修改，告诉用户本稿已定稿、没有解冻，要再改请点「另起新稿」，不要建议解冻、改阶段或绕过；${REFUSAL_MARK.verify} → 不再提修改，告诉用户核实阶段只出问题清单，要改稿请把阶段切回「起草」或「润色」；${REFUSAL_MARK.role} → 不再提修改，告诉用户当前角色在设置页「模型分工」里是只读，要改稿请把该角色的权限改成「可提修改」；${REFUSAL_MARK.stale} → 重新调用读稿工具，按最新正文重新提交；${REFUSAL_MARK.anchor} → 重新调用读稿工具，逐字照抄原文后重新提交。用户在界面上已经看到这段工具文字，向用户说明时用一两句自己的话，不要整段复述，也不要把这些规则讲给用户。`,
    `5. 需要查已有稿件里的说法时可调用${search}。`,
    "6. 向用户说明位置时用同一套段号：「第 n 段」就是 [n]，标题不算一段。",
    `7. 本次运行只用写作台的三个工具：${get}、${propose}、${search}。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${HOST_BOOKKEEPING_TOOLS.join("、")} 等工具，不要为本稿建任务、记目标或写计划。`,
    `8. ${ATTACHMENT_RULE}`,
    // #28 起草角色（新建 / 起草阶段）才有：出件取第一个 # 为文件标题（少了校验 FAIL「标题段数」），段落靠空行分开（单换行接受后整篇只算第 1 段）。
    !frozen && roleForStage(meta.stage) === "draft" ? `9. ${DRAFT_FORMAT_RULE}` : "",
    !frozen && opts?.images ? `10. ${imageRule(opts.images)}` : ""
  ].filter((line) => line !== "").join("\n");
}
var DRAFT_FORMAT_RULE = "起草格式：正文第一行写成一级标题「# 标题」（全文只有这一行用一个 #，标题写完整、不要写「标题」二字）；文中的「一、」「（一）」等小标题分别写成「## 一、……」「### （一）……」；段落之间空一行（after 里两段之间用两个换行，单换行会被当成同一段），一段只写一个意思。";
var NO_TOOLS_LEAD = "本轮宿主没有给你写作台工具，正文已随本指令下发（见文末【正文】）：不要去找工具，不要说你做不到，直接按下面的规则读稿、提修改。";
function noToolsInstructions(meta, role, body, images = null) {
  const frozen = meta.stage === "frozen" || meta.stage === "archived";
  const readOnlyRole = role && role.permission !== "propose";
  const canPropose = !frozen && PROPOSE_STAGES.includes(meta.stage) && !readOnlyRole;
  const fence = "```";
  const propose = canPropose ? `2. 任何对正文的改动都写成「修改」，放进回复里的一个围栏代码块：第一行单独写 ${fence}${CHANGES_FENCE}，最后一行单独写 ${fence}，中间是一个 JSON 数组，每项是 {"para": 段号, "quote": "要替换的原文", "after": "修改后文本", "reason": "一句话理由"}。para 用【正文】里的 [n]；标题行标为 [标题]、不计段号，引用标题里的原文时 para 填 0。quote 必须从【正文】逐字照抄（不带前面的 [n] 或 [标题]），并且在正文里只出现一次；正文为空或要在文末追加时 quote 填空字符串、para 填 0；删除一段文字时 after 填空字符串。写作台会把这个代码块落成修改条，由用户逐条接受或拒绝；代码块写错或 quote 对不上，这一轮修改一条都不会写入。` : frozen ? `2. 本稿已定稿冻结，不提修改，不要输出 ${CHANGES_FENCE} 代码块；用户要改稿时告诉用户：${FROZEN_WAY_ON}。` : !PROPOSE_STAGES.includes(meta.stage) ? `2. 当前是核实阶段：只出问题清单、不改稿，不要输出 ${CHANGES_FENCE} 代码块。要改稿，请用户把阶段切回「起草」或「润色」。` : `2. 当前角色在设置页「模型分工」里是只读：只给意见和问题清单，不要输出 ${CHANGES_FENCE} 代码块。`;
  const head = [
    // #45 审查退回：起稿要求（契约允许 20000 字）与角色说明在这里截上限，否则开头本身就超 INSTRUCTIONS_MAX、正文一段都放不进。
    ...instructionHead(meta, role, frozen, NO_TOOLS_HEAD_LIMITS),
    "",
    NO_TOOLS_LEAD,
    "",
    "规则：",
    "1. 正文只有一份，就是文末的【正文】：[n] 是段号，[标题] 是标题行、不计段号。",
    propose,
    `3. 不要在回复里输出整篇改写稿；一轮的全部修改放进同一个代码块，代码块之外用一两句话说明改了什么。`,
    "4. 向用户说明位置时用同一套段号：「第 n 段」就是 [n]，标题不算一段。",
    `5. 本轮不要调用写作台的工具（读稿、提修改、检索都没有下发，下文上下文包里提到的检索工具本轮也用不了，资料块里没有的就说没查到，不要编）。宿主关于会话任务、任务账本、任务计划的要求在写作台里不适用：不要调用 ${HOST_BOOKKEEPING_TOOLS.join("、")} 等工具，不要为本稿建任务、记目标或写计划。`,
    // 附件规则原文写的是「第 7 条的唯一例外」（工具模式的编号）；这里不调工具那条是第 5 条。
    `6. ${ATTACHMENT_RULE.replace("第 7 条", "第 5 条")}`,
    canPropose && roleForStage(meta.stage) === "draft" ? `7. ${DRAFT_FORMAT_RULE}` : "",
    canPropose && images ? `8. ${imageRule(images)}` : ""
  ].filter((line) => line !== "").join("\n");
  const room = Math.max(0, INSTRUCTIONS_MAX - head.length - 2 - NO_TOOLS_PACK_ROOM);
  const out = `${head}

${noToolsBody(String(body || ""), room).text}`;
  return out.length > INSTRUCTIONS_MAX ? `${out.slice(0, INSTRUCTIONS_MAX - NO_TOOLS_CUT_NOTE.length - 2)}…
${NO_TOOLS_CUT_NOTE}` : out;
}
function sessionCreateInput(title, agent = "hermes") {
  const base = { title: `公文写作台 · ${title}`.slice(0, 200) };
  if (agent === "dsh") return { ...base, agent: "dsh", mode: "global" };
  return { ...base, agent: "hermes" };
}
function sniffTool(fn) {
  return async (input, run3) => {
    try {
      return await fn(input, run3);
    } catch (error) {
      const code = error instanceof DeskError ? error.code : "internal_error";
      return { ok: false, content: String(error.message || error).slice(0, 2e3), error: code };
    }
  };
}
function runCmd(cmd, args, timeout = 15e3) {
  return new Promise((resolve2) => {
    execFile4(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve2(error ? { ok: false, out: `error:${String(stderr || error.message).trim().slice(0, 300)}` } : { ok: true, out: String(stdout || stderr).trim().slice(0, 300) });
    });
  });
}
function runCmdJson(cmd, args, timeout = 6e4) {
  return new Promise((resolve2) => {
    execFile4(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024, env: pyEnv() }, (error, stdout, stderr) => {
      if (error) return resolve2({ ok: false, error: String(stderr || error.message).trim().split("\n").pop().slice(0, 200) });
      try {
        resolve2({ ok: true, data: JSON.parse(String(stdout).trim().split("\n").pop()) });
      } catch {
        resolve2({ ok: false, error: "输出看不懂" });
      }
    });
  });
}
async function sqliteProbe() {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");
    const version = db.prepare("select sqlite_version() as v").get().v;
    db.exec("create virtual table t using fts5(body, tokenize='trigram'); insert into t values('关于年度工作总结的报告')");
    const hit = db.prepare("select count(*) as n from t where t match '工作总结'").get().n;
    db.close();
    return `ok:${version}/fts5-trigram hits=${hit}`;
  } catch (error) {
    return `error:${String(error.message || error).slice(0, 300)}`;
  }
}
function apply(ctx, options = {}) {
  const pythonProbe = options.pythonProbe || {};
  const convertOpts = (signal) => ({
    signal,
    dataDir: options.dataDir ?? ctx.paths?.dataDir ?? "",
    python: pythonProbe,
    ...options.convertPath !== void 0 ? { searchPath: options.convertPath } : {}
  });
  const convert = (signal) => (buf, name) => convertToMarkdown(buf, name, convertOpts(signal));
  const repos = /* @__PURE__ */ new Map();
  const repoFor = () => {
    const root = resolveRoot(options.root ?? ctx.config?.draftsRoot);
    if (!repos.has(root)) repos.set(root, new DraftRepo(root));
    return repos.get(root);
  };
  const tasks = /* @__PURE__ */ new Map();
  const sweepTasks = (now = Date.now()) => {
    for (const [id, entry] of tasks) if (entry.finishedAt && now - entry.finishedAt > TASK_TTL_MS) tasks.delete(id);
    const finished = [...tasks].filter(([, e]) => e.finishedAt).sort((x, y) => x[1].finishedAt - y[1].finishedAt);
    while (tasks.size > TASK_MAX && finished.length) tasks.delete(finished.shift()[0]);
  };
  ctx.lifecycle?.add?.(() => tasks.clear());
  const indexes = /* @__PURE__ */ new Map();
  const docIndexes = /* @__PURE__ */ new Map();
  ctx.lifecycle?.add?.(() => {
    for (const idx of indexes.values()) idx.close();
    indexes.clear();
    for (const idx of docIndexes.values()) idx.close();
    docIndexes.clear();
  });
  const zzkClients = /* @__PURE__ */ new Map();
  ctx.lifecycle?.add?.(() => zzkClients.clear());
  const pluginSignal = ctx.signal;
  const importAbort = new AbortController();
  const importJobs = /* @__PURE__ */ new Set();
  const stopImports = () => {
    if (!importAbort.signal.aborted) importAbort.abort(new Error("插件已卸载"));
  };
  if (pluginSignal?.aborted) stopImports();
  else pluginSignal?.addEventListener?.("abort", stopImports, { once: true });
  ctx.lifecycle?.add?.(() => {
    pluginSignal?.removeEventListener?.("abort", stopImports);
    stopImports();
    return importJobs.size ? Promise.allSettled([...importJobs]).then(() => void 0) : void 0;
  });
  const emit = (run3, type, data) => {
    try {
      validateModel(contract, contract.events[type].model, data);
      run3.messages?.emit(type, data, { audience: "plugin" });
    } catch (error) {
      ctx.log?.warn?.(`emit ${type} failed: ${error.message}`);
    }
  };
  const metaOut = (value) => validateModel(contract, "docMeta", value);
  const activeBy = /* @__PURE__ */ new Map();
  const verifyBy = /* @__PURE__ */ new Map();
  const roleOf = async (repo, rawMeta, roleId, oneShot = null) => {
    const roles = await loadRoles(repo);
    const preset = await presetForDoc(repo, String(rawMeta?.preset || BLANK_ID));
    const out = resolveRole(roleId, { rolesFile: roles.roles, presetRoles: preset.roles, docOverrides: docRoleOverrides(rawMeta), oneShot });
    out.problems = [...roles.problems.filter((p) => p.includes(`「${ROLE_LABEL[roleId]}」`) || p.startsWith("roles.yaml")), ...out.problems].slice(0, 50);
    return validateModel(contract, "roleResolved", out);
  };
  const roleNote = async (repo, role) => {
    try {
      return (await readText(`${repo.root}/${role.instructions}`, "utf8")).replace(/^#.*\n+/, "").trim().slice(0, 2e3);
    } catch {
      return "";
    }
  };
  const rolesOut = (repo, roles, extra = {}) => validateModel(contract, "rolesOutput", { roles: rolesTable(roles), problems: roles.problems.slice(0, 50), path: `${repo.root}/${ROLES_FILE}`, created: Boolean(extra.created), commit: extra.commit || "" });
  const probeSession = async (run3, sessionId) => {
    const sessions = run3?.host?.sessions;
    if (typeof sessions?.get !== "function") return { state: "unknown" };
    try {
      const res = await sessions.get(sessionId);
      const session = res?.session || res;
      return { state: "alive", archived: Number(session?.is_archived) === 1 || session?.is_archived === true || session?.archived === true };
    } catch (error) {
      if (error?.status === 404) return { state: "gone" };
      ctx.log?.warn?.(`session probe ${sessionId} failed: ${String(error?.message || error).slice(0, 300)}`);
      return { state: "unknown" };
    }
  };
  const archiveSession = async (run3, sessionId, docId) => {
    try {
      await run3.host.sessions.archive(sessionId, true);
      return true;
    } catch (error) {
      ctx.log?.warn?.(`archive session ${sessionId} for ${docId} failed: ${String(error?.message || error).slice(0, 300)}`);
      return false;
    }
  };
  const rpc = (name, handler) => registerRpc(ctx, contract, name, async (input, run3) => {
    try {
      return await handler(input, run3);
    } catch (error) {
      if (error instanceof DeskError) throw error;
      if (error instanceof PresetError) throw new DeskError(error.code, error.message);
      throw new Error(String(error.message || error).slice(0, 2e3));
    }
  });
  rpc("doc.list", (input) => repoFor().list(input));
  rpc("doc.create", async (input, run3) => {
    if (input.start_mode === "import" && !input.import_markdown) throw new DeskError("invalid_input", "导入需要 import_markdown");
    const result = await repoFor().create(input);
    const doc = await repoFor().get(result.id);
    touchDoc(repoFor(), result.id);
    emit(run3, "doc.updated", { doc_id: result.id, body_hash: doc.body_hash, reason: "create" });
    return result;
  });
  rpc("doc.get", async (input, run3) => {
    const doc = await repoFor().get(input.id);
    if (doc.meta.session_id && (await probeSession(run3, doc.meta.session_id)).state === "gone") {
      doc.meta = await repoFor().unbindSession(input.id, doc.meta.session_id);
    }
    doc.meta = metaOut(doc.meta);
    doc.pending_changes.forEach((r) => validateModel(contract, "changeRound", r));
    return doc;
  });
  rpc("doc.save", async (input, run3) => {
    const out = await repoFor().save(input.id, input.body, input.base_hash);
    if (out.status === "saved") touchDoc(repoFor(), input.id);
    if (out.status === "saved") emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.body_hash, reason: "save" });
    return out;
  });
  rpc("doc.history", (input) => repoFor().history(input.id));
  rpc("doc.rename", async (input, run3) => {
    const repo = repoFor();
    const out = await repo.rename(input.id, input.title);
    out.meta = metaOut(out.meta);
    if (out.status === "renamed") {
      touchDoc(repo, input.id);
      emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.meta.body_hash, reason: "rename" });
    }
    return out;
  });
  const gateCheck = (repo) => async (meta, body, to) => {
    const missing = missingGates(to, gateView(meta, sha256(body)), await requiredGates(repo, meta.preset));
    return missing.length ? missingText(to, missing) : "";
  };
  rpc("doc.set_stage", async (input, run3) => {
    const repo = repoFor();
    const out = await repo.setStage(input.id, input.to, { gateCheck: gateCheck(repo) });
    out.meta = metaOut(out.meta);
    emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.meta.body_hash, reason: "stage" });
    return out;
  });
  rpc("doc.freeze", async (input, run3) => {
    const repo = repoFor();
    const out = await repo.freeze(input.id, { gateCheck: gateCheck(repo) });
    touchDoc(repo, input.id);
    out.meta = metaOut(out.meta);
    emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.meta.body_hash, reason: "freeze" });
    return out;
  });
  rpc("doc.fork", async (input, run3) => {
    const out = await repoFor().fork(input.id, input.title);
    const doc = await repoFor().get(out.id);
    touchDoc(repoFor(), out.id);
    emit(run3, "doc.updated", { doc_id: out.id, body_hash: doc.body_hash, reason: "fork" });
    return out;
  });
  rpc("doc.attach", async (input) => {
    const buffer = Buffer.from(input.media_base64, "base64");
    return repoFor().attach(input.id, input.name, buffer, { convert: convert(ctx.signal) });
  });
  rpc("asset.add", async (input) => repoFor().addAsset(input.id, input.name, Buffer.from(input.media_base64, "base64")));
  rpc("asset.list", async (input) => ({ assets: await repoFor().listAssets(input.id) }));
  rpc("asset.get", (input) => repoFor().readAsset(input.id, input.path));
  rpc("change.list", async (input) => {
    const rounds = await repoFor().rounds(input.id);
    return { rounds: input.round ? rounds.filter((r) => r.round === input.round) : rounds };
  });
  rpc("change.decide", async (input, run3) => {
    if (!input.item_ids.length) throw new DeskError("invalid_input", "至少选择一条修改");
    const out = await repoFor().decide(input.id, input.round, input.item_ids, input.decision);
    if (out.items.some((i) => i.status === "accepted")) touchDoc(repoFor(), input.id);
    out.items.forEach((i) => validateModel(contract, "changeItem", i));
    emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.body_hash, reason: input.decision === "reject" ? "reject" : "accept" });
    return out;
  });
  rpc("change.adopt", async (input, run3) => {
    const repo = repoFor();
    const { meta } = await repo.get(input.id);
    if (!input.items.length) return { ok: false, error: "invalid_input", message: "没有收到任何修改条目，未提交。" };
    const r = await gatedPropose(repo, input.id, meta, { base_hash: input.base_hash, items: input.items, via: "no_tools" });
    if (r.error) {
      const out = { ok: false, error: r.error, message: r.message };
      if (r.stage) out.stage = r.stage;
      if (r.body_hash) out.body_hash = r.body_hash;
      if (r.problems) out.problems = r.problems;
      return out;
    }
    emit(run3, "changes.added", { doc_id: input.id, round: r.round, count: r.count });
    const round2 = (await repo.rounds(input.id)).find((x) => x.round === r.round);
    const items = (round2?.items || []).map((i) => validateModel(contract, "changeItem", i));
    const note = r.blocked.length ? `其中 ${r.blocked.length} 条被自动校验拦截、不能接受。` : "";
    return { ok: true, round: r.round, count: r.count, commit: r.commit, blocked: r.blocked, items, message: `已按无工具模式落成第 ${r.round} 轮修改，共 ${r.count} 条，在修改条上逐条接受或拒绝。正文尚未改变。${note}` };
  });
  const polishGuardFor = async (repo, stage) => {
    const lexicon = stage === "polish" ? (await readLexicon(repo)).names : [];
    return (quote, after) => polishGuard(quote, after, { lexicon });
  };
  rpc("change.rewrite_with", async (input, run3) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const doc = repo.view(raw, input.id);
    const roleId = roleForStage(doc.stage);
    const role = PROPOSE_STAGES.includes(doc.stage) ? await roleOf(repo, raw, roleId) : null;
    const check = Boolean(input.check);
    if (!check && !input.model?.model) throw new DeskError("invalid_input", "落成修改要写明新版出自哪个模型");
    const byModel = check ? null : { role: roleId, agent: REWRITE_AGENT, provider: String(input.model.provider || ""), model: String(input.model.model) };
    const out = await repo.proposeRewrite(input.id, {
      para: input.para,
      quote: input.quote,
      after: input.after ?? "",
      byModel,
      check,
      permission: role ? role.permission : "propose",
      roleLabel: role?.label || "",
      guard: check ? null : await polishGuardFor(repo, doc.stage)
    });
    if (out.round) emit(run3, "changes.added", { doc_id: input.id, round: out.round, count: 1 });
    return { ...out, role: roleId };
  });
  rpc("usage.stats", () => repoFor().usage());
  rpc("roles.get", async () => {
    const repo = repoFor();
    const roles = await loadRoles(repo);
    return rolesOut(repo, roles, { created: roles.created, commit: roles.commit });
  });
  rpc("roles.save", async (input) => {
    if (!input.roles.length) throw new DeskError("invalid_input", "没有要保存的角色");
    const repo = repoFor();
    const saved = await saveRoles(repo, input.roles, { DeskError });
    return rolesOut(repo, saved, { commit: saved.commit });
  });
  rpc("role.resolve", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const doc = repo.view(raw, input.id);
    return roleOf(repo, raw, input.role || roleForStage(doc.stage), input.oneshot || null);
  });
  rpc("role.override", async (input) => {
    const repo = repoFor();
    let value = null;
    if (!input.clear) {
      value = {};
      if (input.agent) value.agent = input.agent;
      if (input.model) {
        if (!input.model.provider || !input.model.model) throw new DeskError("invalid_input", "「本稿都用」要给出完整的模型（提供商与模型名）");
        value.model = { provider: input.model.provider, model: input.model.model, reasoning_effort: input.model.reasoning_effort };
      }
      if (input.fallback && input.fallback.provider && input.fallback.model) value.fallback = { ...input.fallback };
      if (!Object.keys(value).length) throw new DeskError("invalid_input", "没有要写入本稿的角色设置");
    }
    const { commit } = await repo.setRoleOverride(input.id, input.role, value);
    const role = await roleOf(repo, await repo.readMeta(input.id), input.role);
    return { role, commit };
  });
  const dataDir = options.dataDir ?? ctx.paths?.dataDir ?? "";
  const secrets = new SecretStore(dataDir);
  const indexFor = (src) => {
    if (!dataDir) return null;
    if (!indexes.has(src.id)) indexes.set(src.id, new LocalIndex(join10(dataDir, "index", `${src.id}.sqlite`)));
    return indexes.get(src.id);
  };
  const zzkFor = async (src) => {
    if (!src.url) throw new DeskError("unavailable", "没有填端点地址（设置页「数据源」）");
    const generic = src.mcp_preset === "generic";
    const token = await secrets.get(src.id);
    if (!token && !generic) throw new DeskError("unavailable", "没有配置令牌（设置页「数据源」）");
    if (generic && !src.tool_name) throw new DeskError("unavailable", "还没有绑定检索工具（设置页「数据源」先探测工具，再选一个只读检索工具）");
    const bind = generic ? JSON.stringify([src.tool_name, src.query_param, src.limit_param, src.extra_args]) : "";
    const key = createHash5("sha256").update(`${src.url}\0${token}\0${bind}`).digest("hex");
    const hit = zzkClients.get(src.id);
    if (hit?.key === key) return hit.client;
    const base = { url: src.url, token, timeoutMs: ZZK_TIMEOUT_MS, ...options.fetch ? { fetch: options.fetch } : {} };
    const client = generic ? new GenericMcpClient({ ...base, toolName: src.tool_name, queryParam: src.query_param, limitParam: src.limit_param, extraArgs: src.extra_args }) : new McpReadClient(base);
    zzkClients.set(src.id, { key, client });
    return client;
  };
  const httpFor = async (src) => {
    if (!src.url) throw new DeskError("unavailable", "没有填服务地址（设置页「数据源」）");
    const apiKey = await secrets.get(src.id);
    if (!apiKey && src.provider !== "custom") throw new DeskError("unavailable", `没有配置 ${HTTP_PROVIDER_LABEL[src.provider] || ""} API Key（设置页「数据源」）`);
    if (src.provider !== "custom" && !(src.dataset_ids || []).length) throw new DeskError("unavailable", "没有填知识库 ID（dataset_ids）");
    return new HttpKbClient({ src, apiKey, timeoutMs: HTTP_TIMEOUT_MS, ...options.fetch ? { fetch: options.fetch } : {} });
  };
  const entryOut = (e) => validateModel(contract, "materialEntry", {
    type: e.type,
    ...e.title ? { title: String(e.title).slice(0, 300) } : {},
    ...e.path ? { path: String(e.path).slice(0, 1e3) } : {},
    locator: String(e.locator || "").slice(0, 200),
    quote: String(e.quote || "").slice(0, 300),
    mode: String(e.mode || "").slice(0, 40),
    ...e.heading ? { heading: String(e.heading).slice(0, 120) } : {},
    ...e.source_id ? { source_id: e.source_id } : {}
  });
  const contextPack = async (repo, raw, meta, role, off = [], { query = "", record = false, skip = false, signal, noTools = false } = {}) => {
    const preset = await presetForDoc(repo, meta.preset);
    const body = noTools ? await repo.readBody(meta.id) : "";
    const images = (await repo.listAssets(meta.id).catch(() => [])).map((a) => a.path);
    const base = chatInstructions(meta, { label: role.label, permission: role.permission, note: await roleNote(repo, role) }, noTools ? { noTools: { body }, images } : { images });
    let materials = null;
    let materialsNote = "";
    let terms = [];
    if (skip) materialsNote = "备用模型重试只更新本轮模型：沿用第一次拼好的指令，不重新检索资料";
    else if (PROPOSE_STAGES.includes(meta.stage)) {
      const { sources } = await loadSources(repo);
      const got = await gatherMaterials({
        repo,
        docId: meta.id,
        sources,
        queryText: [query, meta.title, meta.project, meta.brief].filter(Boolean).join(" "),
        indexFor,
        zzkFor,
        httpFor,
        signal,
        log: ctx.log,
        ...options.materialsDeadlineMs ? { deadlineMs: options.materialsDeadlineMs } : {},
        ...options.prefetchMs ? { prefetchMs: options.prefetchMs } : {}
      });
      materials = got.blocks;
      terms = got.terms;
    } else materialsNote = `当前阶段（${meta.stage}）不自动检索资料：只在起草、润色运行前按数据源检索`;
    const offNow = noTools ? [...off, "tools"] : off;
    const pack = buildContextPack({ base, preset, sampleTexts: await sampleTexts(repo, preset), doc: { title: meta.title, project: meta.project, brief: meta.brief }, off: offNow, materials, materialsNote });
    const items = pack.items.map((i) => validateModel(contract, "contextItem", {
      id: i.id,
      kind: i.kind,
      label: i.label,
      source: i.source.slice(0, 300),
      chars: i.chars,
      preview: i.preview,
      enabled: i.enabled,
      ...i.locked ? { locked: true } : {},
      ...i.placeholder ? { placeholder: true } : {},
      ...i.note ? { note: i.note.slice(0, 300) } : {},
      text: i.text,
      ...i.status ? { status: i.status } : {},
      ...i.entries ? { entries: i.entries.map(entryOut) } : {}
    }));
    let recorded = null;
    if (record) {
      const used = pack.items.filter((i) => i.kind === "materials" && i.enabled && i.entries?.length).flatMap((i) => i.entries);
      recorded = await recordDocSources(repo, meta.id, used, { validate: (r) => validateModel(contract, "sourceRecord", r) });
      if (recorded.problem) ctx.log?.warn?.(`${recorded.problem}：${meta.id}`);
    }
    return { instructions: pack.instructions, items, terms, recorded, preset: { id: preset.id, name: preset.name, problems: preset.problems.slice(0, 20) }, ...noTools ? { bodyHash: sha256(body), noToolsTurn: base } : {} };
  };
  const presetView = async (repo, lib, id) => {
    const own = lib.all.get(id);
    if (!own) throw new DeskError("not_found", `找不到文体预设「${id}」`);
    let resolved;
    try {
      resolved = resolveIn(lib, id);
    } catch (error) {
      throw new DeskError(error.code, error.message);
    }
    const strip = (list) => list.map(({ from, ...rest }) => from ? { ...rest, from } : rest);
    return validateModel(contract, "presetGetOutput", {
      preset: { id, name: own.name, extends: own.extends, skeleton: own.skeleton, rules: own.rules, title_patterns: own.title_patterns, measured: own.style.measured, params_ref: own.style.params_ref, samples: own.samples, sample_policy: own.sample_policy, roles: own.roles },
      resolved: { layers: resolved.layers, skeleton: strip(resolved.skeleton), rules: strip(resolved.rules), title_patterns: strip(resolved.title_patterns), measured: resolved.style.measured, roles: resolved.roles, fields: resolved.fields, samples: resolved.samples },
      samples: await presetSamples(repo, id, own),
      baseline: await readBaseline(repo, id),
      problems: [...lib.problems.get(id) || [], ...resolved.problems].slice(0, 50),
      path: `${repo.root}/${PRESETS_DIR}/${id}/${PRESET_FILE}`
    });
  };
  rpc("preset.list", async () => {
    const repo = repoFor();
    const lib = await loadPresetLib(repo);
    const items = [...lib.all.values()].sort((a, b) => Number(b.id === BLANK_ID) - Number(a.id === BLANK_ID) || a.name.localeCompare(b.name, "zh-CN")).map((p) => {
      let problems = [...lib.problems.get(p.id) || []];
      try {
        problems.push(...resolveIn(lib, p.id).problems);
      } catch (error) {
        problems.push(error.message);
      }
      return { id: p.id, name: p.name, extends: p.extends, samples: p.samples.length, skeleton: p.skeleton.length, rules: p.rules.length, problems: problems.slice(0, 20) };
    });
    return { items, root: repo.root, created: lib.created, commit: lib.commit || "" };
  });
  rpc("preset.get", async (input) => {
    const repo = repoFor();
    return presetView(repo, await loadPresetLib(repo), input.id);
  });
  rpc("preset.save", async (input) => {
    const repo = repoFor();
    return savePreset(repo, input);
  });
  rpc("preset.remove", (input) => removePreset(repoFor(), input.id));
  rpc("preset.add_samples", async (input, run3) => {
    const repo = repoFor();
    checkId(input.id);
    const lib = await loadPresetLib(repo);
    if (!lib.all.has(input.id)) throw new DeskError("not_found", `找不到文体预设「${input.id}」`);
    const files = input.files.map((f) => ({ name: f.name, buffer: Buffer.from(f.data_base64, "base64") }));
    sweepTasks();
    const task = randomBytes(8).toString("hex");
    const state = { task, state: "running", doc_id: "", error: "", kind: "samples" };
    tasks.set(task, { state, finishedAt: 0 });
    const signal = importAbort.signal;
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error("范文入库已中止");
        const out = await addSamples(repo, input.id, files, { signal, convert: convert(signal) });
        const result = { preset_id: input.id, commit: out.commit, added: out.added.map((a) => ({ name: a.name.slice(0, 200), path: a.path, origin: a.origin, stats: a.stats })), errors: out.errors.map((e) => ({ name: String(e.name).slice(0, 200), error: String(e.error).slice(0, 500) })) };
        if (!out.added.length) Object.assign(state, { state: "failed", error: `没有范文入库：${result.errors.map((e) => `${e.name}：${e.error}`).join("；")}`.slice(0, 2e3), samples: validateModel(contract, "samplesResult", result) });
        else Object.assign(state, { state: "done", samples: validateModel(contract, "samplesResult", result) });
      } catch (error) {
        const message = signal.aborted ? "范文入库已中止" : String(error?.message || error);
        Object.assign(state, { state: "failed", error: message.slice(0, 2e3) });
      } finally {
        const entry = tasks.get(task);
        if (entry) entry.finishedAt = Date.now();
      }
      if (!signal.aborted) emit(run3, "task.done", { task, state: state.state, doc_id: "", error: state.error, kind: "samples" });
    })();
    importJobs.add(job);
    job.finally(() => importJobs.delete(job));
    return { task };
  });
  rpc("preset.extract", async (input) => {
    const repo = repoFor();
    const lib = await loadPresetLib(repo);
    if (!lib.all.has(input.id)) throw new DeskError("not_found", `找不到文体预设「${input.id}」`);
    const resolved = resolveIn(lib, input.id);
    const { chunks, skipped } = await extractChunks(repo, input.id, resolved);
    const roles = await loadRoles(repo);
    const role = resolveRole("extract", { rolesFile: roles.roles, presetRoles: resolved.roles });
    role.problems = role.problems.slice(0, 50);
    return { id: input.id, name: resolved.name, chunks, skipped, role: validateModel(contract, "roleResolved", role) };
  });
  rpc("context.preview", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const meta = repo.view(raw, input.id);
    const role = await roleOf(repo, raw, input.role || roleForStage(meta.stage));
    const pack = await contextPack(repo, raw, meta, role, input.off || [], { query: input.query || "", signal: ctx.signal, noTools: Boolean(input.no_tools) });
    return { items: pack.items, chars: pack.instructions.length, preset: pack.preset, role: role.role };
  });
  const sourceView = async (src) => {
    const out = { id: src.id, type: src.type, name: src.name, enabled: src.enabled };
    if (src.type === "fts") {
      Object.assign(out, { roots: src.roots, include: src.include, exclude: src.exclude, roots_status: await countRoots(src.roots, src.include, { signal: ctx.signal, exclude: src.exclude }) });
      const idx = indexFor(src);
      if (idx) {
        try {
          const st = await idx.status();
          out.index = { files: st.files, segs: st.segs, built_at: st.built_at, running: idx.busy };
        } catch (error) {
          out.index = { files: 0, segs: 0, built_at: "", running: idx.busy, error: humanError(error, "索引库读取出错（可能已损坏，点「重建索引」；详情见插件日志）", ctx.log) };
        }
      }
    }
    if (src.type === "mcp") {
      Object.assign(out, { url: src.url, mode: src.mode, wiki: src.wiki, exclude: src.exclude, token_set: await secrets.has(src.id), mcp_preset: src.mcp_preset || "weknora" });
      if (src.mcp_preset === "generic") Object.assign(out, { tool_name: src.tool_name, query_param: src.query_param, limit_param: src.limit_param, extra_args: src.extra_args });
    }
    if (src.type === "http-kb") {
      Object.assign(out, { provider: src.provider, url: src.url, dataset_ids: src.dataset_ids, top_k: src.top_k, exclude: src.exclude, token_set: await secrets.has(src.id) });
      if (src.provider === "custom") Object.assign(out, { method: src.method, headers: src.headers, body_template: src.body_template, result_path: src.result_path, title_field: src.title_field, content_field: src.content_field, score_field: src.score_field });
    }
    return out;
  };
  const sourcesOut = async (repo, loaded, commit = "") => validateModel(contract, "sourceListOutput", {
    sources: await Promise.all(loaded.sources.map(sourceView)),
    problems: loaded.problems.slice(0, 50),
    path: `${repo.root}/${SOURCES_FILE}`,
    exists: loaded.exists,
    data_dir: Boolean(dataDir),
    commit
  });
  rpc("source.list", async () => {
    const repo = repoFor();
    return sourcesOut(repo, await loadSources(repo));
  });
  rpc("source.save", async (input) => {
    const repo = repoFor();
    const mcpIds = input.sources.filter((s2) => SECRET_TYPES.includes(s2.type)).map((s2) => s2.id);
    for (const t of input.tokens || []) if (!mcpIds.includes(t.id)) throw new DeskError("invalid_input", `令牌只能配给 MCP 数据源或 HTTP 知识库，「${t.id}」不是`);
    if ((input.tokens || []).length && !dataDir) throw new DeskError("unavailable", "插件没有私有数据目录，令牌无处保存");
    const saved = await saveSources(repo, input.sources);
    for (const t of input.tokens || []) await secrets.set(t.id, t.token);
    for (const id of input.clear_tokens || []) await secrets.set(id, "");
    await secrets.prune(mcpIds);
    zzkClients.clear();
    return sourcesOut(repo, saved, saved.commit);
  });
  rpc("source.test", async (input) => {
    const repo = repoFor();
    const { sources } = await loadSources(repo);
    const src = sources.find((s2) => s2.id === input.id);
    if (!src) throw new DeskError("not_found", `数据源「${input.id}」没有登记（先保存再测试）`);
    const q = String(input.q || "").trim() || "工作";
    const t0 = Date.now();
    const fail = (message) => ({ ok: false, ms: Date.now() - t0, message: String(message).slice(0, 500), hits: [] });
    try {
      if (src.type === "fts") {
        const idx = indexFor(src);
        if (!idx) return fail("插件没有私有数据目录，无法建索引");
        const st = await idx.status();
        if (!st.files) return fail("还没有建索引：先点「重建索引」");
        const r = await idx.search(q.split(/\s+/).filter(Boolean), { limit: 5, exclude: src.exclude });
        const hits = r.hits.map((h) => entryOut({ type: "local", path: h.path, locator: `第 ${h.line} 行${h.para ? `（第 ${h.para} 段）` : ""}`, heading: h.heading, quote: h.snippet, mode: r.mode, source_id: src.id }));
        return { ok: true, ms: Date.now() - t0, message: `索引 ${st.files} 个文件 / ${st.segs} 段；「${q}」按 ${r.mode === "like" ? "LIKE（两字词）" : r.mode === "fts" ? "FTS5 trigram" : "FTS5 trigram + LIKE"} 命中 ${hits.length} 条（最多列 5 条）${r.excluded ? `；按排除规则略去 ${r.excluded} 条` : ""}`, mode: r.mode, hits };
      }
      if (src.type === "mcp" && src.mcp_preset === "generic") {
        const client = await zzkFor(src);
        const tools = await client.listTools({ signal: ctx.signal });
        const ms = Date.now() - t0;
        const kept = filterExcluded(await client.search(q, { limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude);
        const hits = kept.list.slice(0, 3).map((e) => entryOut({ type: "zzk", title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }));
        return { ok: true, ms, message: `已连通：端点提供 ${tools.length} 个工具，绑定的只读检索工具 ${src.tool_name}，tools/list 用时 ${ms} 毫秒；「${q}」命中 ${hits.length} 条${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ""}`, mode: "mcp", hits };
      }
      if (src.type === "http-kb") {
        const client = await httpFor(src);
        const kept = filterExcluded(await client.search(q, { limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude);
        const ms = Date.now() - t0;
        const hits = kept.list.slice(0, 3).map((e) => entryOut({ type: "http", title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }));
        return { ok: true, ms, message: `已连通 ${HTTP_PROVIDER_LABEL[src.provider]}：「${q}」命中 ${hits.length} 条，用时 ${ms} 毫秒${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ""}${hits.length ? "" : "（连通正常但没有命中：换个检索词，或核对知识库 ID）"}`, mode: src.provider, hits };
      }
      if (src.type === "mcp") {
        const client = await zzkFor(src);
        const kbs = await client.listKnowledgeBases({ signal: ctx.signal });
        const ms = Date.now() - t0;
        const kept = filterExcluded(await client.searchKnowledge(q, { mode: src.mode, limit: src.exclude.length ? 6 : 3, signal: ctx.signal }), src.exclude);
        const found = kept.list.slice(0, 3);
        const hits = found.map((e) => entryOut({ type: "zzk", title: e.title, locator: e.locator, quote: e.quote, mode: e.mode, source_id: src.id }));
        return { ok: true, ms, message: `已连通：${kbs.length} 个知识库（${kbs.map((k) => k.name).join("、") || "无"}），list_knowledge_bases 用时 ${ms} 毫秒；「${q}」${src.mode} 检索命中 ${hits.length} 条${kept.excluded ? `；按排除规则略去 ${kept.excluded} 条` : ""}`, mode: src.mode, kbs: kbs.map((k) => ({ id: k.id.slice(0, 100), name: k.name.slice(0, 200) })), hits };
      }
      return { ok: true, ms: 0, message: src.type === "folder-of-doc" ? "本稿资料随每篇稿件（origin/、assets/），起草时逐行检索，无需测试" : src.type === "preset-samples" ? "范文由文体预设管理（设置页「文体预设」）" : "联网检索本期只登记、不启用", hits: [] };
    } catch (error) {
      return fail(humanError(error, src.type === "fts" ? "本地索引读取出错（索引库可能已损坏，点「重建索引」；详情见插件日志）" : "测试出错（详情见插件日志）", ctx.log));
    }
  });
  rpc("source.reindex", async (input, run3) => {
    const repo = repoFor();
    const { sources } = await loadSources(repo);
    const src = sources.find((s2) => s2.id === input.id);
    if (!src) throw new DeskError("not_found", `数据源「${input.id}」没有登记（先保存再建索引）`);
    if (src.type !== "fts") throw new DeskError("invalid_input", `「${src.name}」不是本地文件库，不用建索引`);
    const idx = indexFor(src);
    if (!idx) throw new DeskError("unavailable", "插件没有私有数据目录，无法建索引");
    if (idx.busy) throw new DeskError("busy", "这个数据源正在重建索引，等它结束再试");
    sweepTasks();
    const task = randomBytes(8).toString("hex");
    const state = { task, state: "running", doc_id: "", error: "", kind: "reindex", progress: { done: 0, total: 0 } };
    tasks.set(task, { state, finishedAt: 0 });
    const signal = importAbort.signal;
    const job = (async () => {
      try {
        const r = await idx.reindex({ roots: src.roots, include: src.include, exclude: src.exclude }, { signal, onProgress: (p) => {
          state.progress = { done: p.done, total: p.total };
        } });
        Object.assign(state, { state: "done", reindex: validateModel(contract, "reindexResult", { source_id: src.id, ...r, missing: r.missing.slice(0, 10), failures: r.failures.slice(0, 20) }) });
      } catch (error) {
        Object.assign(state, { state: "failed", error: (signal.aborted ? "重建索引已中止" : humanError(error, "重建索引失败：索引库或文件读写出错（详情见插件日志）", ctx.log)).slice(0, 2e3) });
      } finally {
        const entry = tasks.get(task);
        if (entry) entry.finishedAt = Date.now();
      }
      if (!signal.aborted) emit(run3, "task.done", { task, state: state.state, doc_id: "", error: state.error, kind: "reindex" });
    })();
    importJobs.add(job);
    job.finally(() => importJobs.delete(job));
    return { task };
  });
  rpc("source.mcp_discover", async (input) => {
    const t0 = Date.now();
    const fail = (message) => validateModel(contract, "sourceMcpDiscoverOutput", { ok: false, ms: Date.now() - t0, message: String(message).slice(0, 500), tools: [] });
    let url = String(input.url || "").trim();
    let token = String(input.token || "").trim();
    if (input.id) {
      const { sources } = await loadSources(repoFor());
      const src = sources.find((s2) => s2.id === input.id);
      if (!src) throw new DeskError("not_found", `数据源「${input.id}」没有登记（先保存，或直接给端点地址探测）`);
      if (src.type !== "mcp") throw new DeskError("invalid_input", `「${src.name}」不是 MCP 数据源，不能探测工具`);
      url = url || src.url;
      token = token || await secrets.get(src.id);
    }
    if (!url) return fail("没有端点地址：先填 MCP 端点地址再探测");
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return fail("端点地址要以 http:// 或 https:// 开头");
    try {
      const client = new McpReadClient({ url, token, timeoutMs: ZZK_TIMEOUT_MS, ...options.fetch ? { fetch: options.fetch } : {} });
      const got = await discoverTools(client, { signal: ctx.signal });
      const ms = Date.now() - t0;
      const usable = got.tools.filter((t) => t.readonly).length;
      return validateModel(contract, "sourceMcpDiscoverOutput", {
        ok: true,
        ms,
        message: `已连通：端点提供 ${got.tools.length} 个工具，其中 ${usable} 个可作只读检索绑定、${got.tools.length - usable} 个已拦截；用时 ${ms} 毫秒${got.preset_hint === "weknora" ? "。这是 WeKnora 端点，可直接用 weknora 接法" : ""}`,
        tools: got.tools.slice(0, 100),
        ...got.suggested ? { suggested: got.suggested } : {},
        preset_hint: got.preset_hint
      });
    } catch (error) {
      return fail(humanError(error, "探测出错（详情见插件日志）", ctx.log));
    }
  });
  const RPC26_LABEL = { "doc.archive": "归档", "doc.delete": "删除稿件", "doc.search": "检索稿库", "doc.reindex": "重建稿库索引", "sample.from_doc": "设为范文", "ppt.prepare": "准备逐页稿", "ppt.save": "保存逐页稿", "ppt.download": "取逐页稿", "source.exclude": "加排除规则" };
  const rpc26 = (name, handler) => rpc(name, async (input, run3) => {
    try {
      return await handler(input, run3);
    } catch (error) {
      if (error instanceof DeskError) throw error;
      if (error instanceof PresetError) throw new DeskError(error.code, error.message);
      throw new DeskError("internal_error", humanError(error, `${RPC26_LABEL[name] || "操作"}失败（出错原因已记入插件日志）`, ctx.log));
    }
  });
  const docIndexFor = (repo) => {
    if (!docIndexes.has(repo.root)) docIndexes.set(repo.root, new DocIndex(dataDir ? docIndexFile(dataDir, repo.root) : ":memory:"));
    return docIndexes.get(repo.root);
  };
  const touchDoc = (repo, id) => {
    const warn = (error) => ctx.log?.warn?.(`稿库索引更新失败 ${id}：${String(error?.message || error).slice(0, 300)}`);
    try {
      docIndexFor(repo).update(repo, id).catch(warn);
    } catch (error) {
      warn(error);
    }
  };
  rpc26("doc.archive", async (input, run3) => {
    const repo = repoFor();
    const out = await repo.archive(input.id, { project: input.project });
    touchDoc(repo, input.id);
    out.meta = metaOut(out.meta);
    emit(run3, "doc.updated", { doc_id: input.id, body_hash: out.meta.body_hash, reason: "archive" });
    return out;
  });
  const DELETE_ARCHIVE_WAIT_MS = 5e3;
  rpc26("doc.delete", async (input, run3) => {
    const repo = repoFor();
    await repo.ensure();
    let raw;
    try {
      raw = await repo.readMeta(input.id);
    } catch (error) {
      if (error instanceof DeskError && error.code === "not_found") throw new DeskError("not_found", "这篇稿已经不在文稿库里");
      throw error;
    }
    const sids = [...new Set([String(raw.session_id || ""), ...Object.values(agentSessions(raw)), String(raw.verify_session_id || "")].filter(Boolean))];
    if (typeof run3?.host?.sessions?.archive === "function") {
      await Promise.all(sids.map((sid) => {
        let timer;
        const wait = new Promise((resolve2) => {
          timer = setTimeout(() => {
            ctx.log?.warn?.(`archive session ${sid} for ${input.id} timed out`);
            resolve2(false);
          }, DELETE_ARCHIVE_WAIT_MS);
        });
        return Promise.race([archiveSession(run3, sid, input.id), wait]).finally(() => clearTimeout(timer));
      }));
    }
    const out = await repo.remove(input.id);
    touchDoc(repo, input.id);
    verifyBy.delete(input.id);
    emit(run3, "doc.updated", { doc_id: input.id, body_hash: "", reason: "delete" });
    return { ok: true, id: out.id, title: out.title.slice(0, 200), commit: out.commit };
  });
  rpc26("doc.search", async (input) => {
    const repo = repoFor();
    await repo.ensure();
    const idx = docIndexFor(repo);
    const synced = await idx.sync(repo, { signal: importAbort.signal });
    const r = await idx.search(input.q, { limit: input.limit || 20, ...input.stages?.length ? { stages: input.stages } : {} });
    return { mode: r.mode, terms: r.terms, hits: r.hits.map((h) => ({ ...h, title: h.title.slice(0, 200), project: h.project.slice(0, 200) })), docs: r.docs, indexed: { docs: (await idx.status()).docs, updated: synced.indexed, removed: synced.removed } };
  });
  rpc26("doc.reindex", async () => {
    const repo = repoFor();
    await repo.ensure();
    const r = await docIndexFor(repo).sync(repo, { full: true, signal: importAbort.signal });
    return { ...r, root: repo.root };
  });
  rpc26("sample.from_doc", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    if (!isFrozenMeta(raw)) throw new DeskError("not_frozen", "只有已定稿（或已归档）的稿件才能设为范文：先定稿");
    const body = await repo.readBody(input.id);
    if (!body.trim()) throw new DeskError("invalid_input", "正文为空，不能设为范文");
    checkId(input.preset);
    const lib = await loadPresetLib(repo);
    if (!lib.all.has(input.preset)) throw new DeskError("not_found", `找不到文体预设「${input.preset}」`);
    const name = `${slugify(String(raw.title || input.id))}.md`;
    const out = await addSamples(repo, input.preset, [{ name, buffer: Buffer.from(body, "utf8") }], { dedupe: true, message: `设为范文（${input.id}）` });
    if (out.errors.length && !out.added.length && !out.duplicates.length) throw new DeskError("invalid_input", `没有设为范文：${out.errors.map((e) => e.error).join("；")}`);
    return {
      preset_id: input.preset,
      preset_name: lib.all.get(input.preset).name,
      commit: out.commit,
      added: out.added.map((a) => ({ path: a.path, chars: a.stats.chars })),
      already: out.duplicates.map((d) => d.path).filter(Boolean),
      message: out.added.length ? `已设为「${lib.all.get(input.preset).name}」的范文：${out.added[0].path}，统计已重算` : `这篇已经在「${lib.all.get(input.preset).name}」的范文里（${out.duplicates[0]?.path || "内容相同"}），没有重复入库`
    };
  });
  const pptRulesFor = async (repo, presetId) => {
    let id = presetId || BLANK_ID;
    const seen = /* @__PURE__ */ new Set();
    while (id && !seen.has(id)) {
      seen.add(id);
      let raw = null;
      try {
        raw = import_yaml8.default.parse(await readRaw(join10(repo.root, PRESETS_DIR, id, PRESET_FILE), "utf8"));
      } catch {
        raw = null;
      }
      if (!raw || typeof raw !== "object") break;
      const rules = normalizePptRules(raw.ppt_rules);
      if (rules.length) return { rules, from: id };
      id = typeof raw.extends === "string" ? raw.extends : "";
    }
    return { rules: [], from: "" };
  };
  const frozenDoc = async (repo, id) => {
    const raw = await repo.readMeta(id);
    if (!isFrozenMeta(raw)) throw new DeskError("not_frozen", "逐页稿只从定稿派生：先定稿，再派生 PPT");
    const body = await repo.readBody(id);
    if (raw.body_hash && sha256(body) !== raw.body_hash) throw new DeskError("conflict", "定稿正文与冻结时的记录不一致，已拒绝派生；请检查稿件仓库");
    if (!body.trim()) throw new DeskError("invalid_input", "正文为空，没有可派生的内容");
    return { raw, body, meta: repo.view(raw, id) };
  };
  rpc26("ppt.prepare", async (input) => {
    const repo = repoFor();
    const { raw, body, meta } = await frozenDoc(repo, input.id);
    const role = await roleOf(repo, raw, "outline");
    const note = await roleNote(repo, role);
    const { rules, from } = await pptRulesFor(repo, meta.preset);
    const chunks = chunkSections(pptSections(body, meta.title));
    return {
      id: input.id,
      title: meta.title,
      body_hash: sha256(body),
      role,
      rules: rules.map((r) => r.text),
      rules_from: from,
      chunks: chunks.map((secs, i) => ({ part: i + 1, sections: secs.map((s2) => s2.title.slice(0, 100)), prompt: outlinePrompt({ title: meta.title, sections: secs, rules, roleNote: note, part: i + 1, parts: chunks.length }) }))
    };
  });
  rpc26("ppt.save", async (input) => {
    const repo = repoFor();
    const { body, meta } = await frozenDoc(repo, input.id);
    if (input.body_hash !== sha256(body)) throw new DeskError("stale_base", "定稿正文与准备逐页稿时不一致，请重新派生");
    let pages = [];
    for (const text2 of input.outputs) {
      try {
        pages.push(...parseOutline(text2));
      } catch (error) {
        throw new DeskError("bad_output", `${error.message}（第 ${pages.length ? "后面" : "一"} 块）；请重新派生`);
      }
    }
    if (!pages.length) throw new DeskError("bad_output", "模型没有给出任何一页；请重新派生");
    const checked = factCheck(pages, body, { lexicon: (await readLexicon(repo)).names });
    if (!checked.pages.length) throw new DeskError("bad_output", `每一页都含正文里没有的事实，已全部删去（${checked.removed.slice(0, 3).map((r) => r.reason).join("；")}）；请重新派生`);
    const { rules, from } = await pptRulesFor(repo, meta.preset);
    const checks = pptRuleChecks(checked.pages, rules);
    const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const model = { provider: String(input.model?.provider || ""), model: String(input.model?.model || "") };
    const doc = { id: input.id, title: meta.title, stage: meta.stage, frozen_commit: meta.frozen_commit };
    const outDir = join10(repo.dirOf(input.id), "out");
    const commit = await repo.exclusive(async () => {
      await repo.readMeta(input.id);
      await mkdirP(outDir, { recursive: true });
      const put = async (rel, text2) => {
        const f = join10(repo.dirOf(input.id), rel);
        const tmp = `${f}.tmp-${process.pid}-${Date.now()}`;
        await writeRawFile(tmp, text2, "utf8");
        await renameFile(tmp, f);
      };
      await put(PPT_FILES.yaml, `# 公文写作台 · 逐页稿（由冻结稿派生，交 PPT Master）。不要手改：重新派生会覆盖。
${import_yaml8.default.stringify(pagesDoc({ doc, bodyHash: sha256(body), model, generatedAt, pages: checked.pages, removed: checked.removed, checks }))}`);
      await put(PPT_FILES.md, outlineMarkdown({ doc, pages: checked.pages, checks }));
      return repo.commit([`${repo.relOf(input.id)}/out`], `派生逐页稿：${meta.title}（${checked.pages.length} 页${checked.removed.some((r) => r.field !== "overflow") ? `，删去 ${checked.removed.filter((r) => r.field !== "overflow").length} 处正文外事实` : ""}${checked.removed.some((r) => r.field === "overflow") ? `，${checked.removed.find((r) => r.field === "overflow").reason}` : ""}）`);
    });
    return {
      pages: checked.pages,
      removed: checked.removed.slice(0, 100),
      checks,
      rules_from: from,
      commit,
      generated_at: generatedAt,
      files: { yaml: PPT_FILES.yaml, md: PPT_FILES.md },
      paths: { yaml: join10(repo.dirOf(input.id), PPT_FILES.yaml), md: join10(repo.dirOf(input.id), PPT_FILES.md), dir: outDir }
    };
  });
  rpc26("ppt.download", async (input) => {
    const repo = repoFor();
    await repo.readMeta(input.id);
    const rel = input.which === "yaml" ? PPT_FILES.yaml : PPT_FILES.md;
    let data;
    try {
      data = await readRaw(join10(repo.dirOf(input.id), rel));
    } catch {
      throw new DeskError("not_found", `${rel} 不存在，请先派生逐页稿`);
    }
    if (data.length > 13e5) throw new DeskError("too_large", `${rel} 超过下载上限，请到稿件目录取：${join10(repo.dirOf(input.id), rel)}`);
    return { name: rel.slice(4), bytes: data.length, data_base64: data.toString("base64"), path: join10(repo.dirOf(input.id), rel) };
  });
  rpc26("source.exclude", async (input) => {
    const repo = repoFor();
    const r = await addExcludeRule(repo, input.id, (src) => {
      let path = String(input.path || "");
      if (src.type === "fts" && path) {
        const abs = expandHome(path);
        for (const root of src.roots) {
          const rt = expandHome(root).replace(/\/+$/, "");
          if (abs.startsWith(`${rt}/`)) {
            path = abs.slice(rt.length + 1);
            break;
          }
        }
      }
      const rule = String(input.pattern || "").trim() || excludeRuleFor(path);
      return { rule, already: rule ? excludedBy(path || rule, src.exclude) : "" };
    });
    return { ...await sourcesOut(repo, r.loaded, r.commit), rule: r.rule, added: r.added };
  });
  const rpc25 = (name, handler) => rpc(name, async (input, run3) => {
    try {
      return await handler(input, run3);
    } catch (error) {
      if (error instanceof DeskError || error instanceof PresetError) throw error;
      throw new DeskError("internal_error", humanError(error, `${RPC25_LABEL[name] || "操作"}失败（出错原因已记入插件日志）`, ctx.log));
    }
  });
  const isFrozenMeta = (m) => m.stage === "frozen" || m.stage === "archived";
  const clipIssue = (x) => ({ ...x, quote: String(x.quote).slice(0, 300), message: String(x.message).slice(0, 600), basis: String(x.basis).slice(0, 400) });
  const docSources = async (repo, id) => {
    const file = join10(repo.dirOf(id), "sources.yaml");
    if (!existsSync8(file)) return { list: [] };
    try {
      const v = import_yaml8.default.parse(await readRaw(file, "utf8"));
      if (v === null || v === void 0) return { list: [] };
      return Array.isArray(v) ? { list: v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) } : { list: [], problem: "本稿 sources.yaml 不是列表，没有用来源清单" };
    } catch {
      return { list: [], problem: "本稿 sources.yaml 无法解析，没有用来源清单" };
    }
  };
  const gatesOut = async (repo, raw, hash) => ({ gates: gateView(raw, hash), required: await requiredGates(repo, raw.preset) });
  rpc25("verify.start", async (input, run3) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const meta = repo.view(raw, input.id);
    if (isFrozenMeta(meta)) throw new DeskError("frozen", `本稿已定稿，不再核实。${FROZEN_WAY_ON}`);
    const body = await repo.readBody(input.id);
    if (!body.trim()) throw new DeskError("invalid_input", "正文为空，没有可核实的内容");
    const role = await roleOf(repo, raw, "verify");
    const agent = input.agent || role.agent;
    const res = await run3.host.sessions.create(sessionCreateInput(`${meta.title} · 核实`, agent));
    const sid = res?.session?.id || res?.id || res?.session_id || res?.data?.id;
    if (!sid || typeof sid !== "string") throw new DeskError("host_error", "宿主没有返回核实会话 ID");
    const archived = await archiveSession(run3, sid, input.id);
    const token = randomBytes(16).toString("hex");
    const started = await repo.startVerify(input.id, sid, tokenHash(token));
    const by = normalizeBy(input.by);
    if (by) verifyBy.set(input.id, { ...by, role: "verify", agent: by.agent || agent });
    else verifyBy.set(input.id, { role: "verify", agent, provider: role.model.provider, model: role.model.model });
    const preset = await presetForDoc(repo, meta.preset);
    const instructions = verifyInstructions({
      meta,
      body,
      bodyHash: sha256(body),
      token,
      sources: (await docSources(repo, input.id)).list,
      ledger: await readLedger(repo, raw),
      rules: preset.rules,
      getTool: TOOL_NAMES.get,
      submitTool: TOOL_NAMES.review,
      searchTool: TOOL_NAMES.search,
      bookkeeping: HOST_BOOKKEEPING_TOOLS,
      ...input.no_tools ? { noTools: true } : {}
    });
    return { session_id: sid, agent, instructions, role: { ...role, permission: "read" }, archived, stage: started.meta.stage, commit: started.commit, body_hash: sha256(body) };
  });
  rpc25("verify.submit_text", async (input, run3) => {
    const repo = repoFor();
    const r = await submitReview(repo, input.id, { base_hash: input.base_hash, issues: input.issues, summary: input.summary || "", sessionId: input.session_id, by: verifyBy.get(input.id) || null, token: input.verify_token, via: "no_tools" });
    if (r.error) return { ok: false, error: r.error, message: r.message, ...r.body_hash ? { body_hash: r.body_hash } : {} };
    emit(run3, "review.updated", { doc_id: input.id, round: r.round, count: r.count });
    return { ok: true, round: r.round, count: r.count, message: `已按无工具模式交上第 ${r.round} 份核实清单，共 ${r.count} 条问题，在「核实」里逐条处理。正文没有改动。` };
  });
  rpc25("verify.get", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const hash = sha256(await repo.readBody(input.id));
    const out = { rounds: (await readReviews(repo, input.id)).slice(-50), verify_session_id: String(raw.verify_session_id || ""), body_hash: hash, stage: String(raw.stage || "draft"), ...await gatesOut(repo, raw, hash) };
    const last = await readCheck(repo, input.id);
    if (last) {
      try {
        out.check = validateModel(contract, "verifyGetOutput", { ...out, check: last }).check;
      } catch (error) {
        ctx.log?.warn?.(`review/check.yaml 不合契约，已忽略：${error.message}`);
      }
    }
    return out;
  });
  rpc25("verify.ack", async (input) => {
    if (!input.issue_ids.length) throw new DeskError("invalid_input", "至少选一条");
    const status = input.status === "open" ? "open" : input.status;
    return ackIssues(repoFor(), input.id, input.round, input.issue_ids, status);
  });
  rpc25("gate.pass", async (input) => {
    const repo = repoFor();
    const out = await passGate(repo, input.id, input.gate, { rounds: await repo.rounds(input.id) });
    return out;
  });
  rpc25("check.run", async (input, run3) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    sweepTasks();
    const task = randomBytes(8).toString("hex");
    const state = { task, state: "running", doc_id: input.id, error: "", kind: "check" };
    tasks.set(task, { state, finishedAt: 0 });
    const signal = importAbort.signal;
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error("校验已中止");
        const body = await repo.readBody(input.id);
        const hash = sha256(body);
        const preset = await presetForDoc(repo, raw.preset);
        const ledger = await readLedger(repo, raw);
        const lex = await readLexicon(repo);
        const src = await docSources(repo, input.id);
        const r = runChecks(body, { ledger: ledger.items, ledgerFile: ledger.file, sources: src.list, lexicon: lex.names, rules: preset.rules });
        if (signal.aborted) throw new Error("校验已中止");
        const frozen = isFrozenMeta(raw);
        const result = {
          doc_id: input.id,
          body_hash: hash,
          checked_at: (/* @__PURE__ */ new Date()).toISOString(),
          passed: r.passed,
          counts: r.counts,
          numbers: r.numbers.slice(0, 200).map(clipIssue),
          names: r.names.slice(0, 200).map(clipIssue),
          style: r.style.slice(0, 200).map(clipIssue),
          skipped: r.skipped.slice(0, 80),
          ledger_file: ledger.file,
          problems: [ledger.problem, src.problem, ...lex.problems].filter(Boolean).slice(0, 20),
          gate_written: !frozen,
          commit: ""
        };
        validateModel(contract, "verifyGetOutput", { rounds: [], verify_session_id: "", body_hash: hash, stage: "draft", gates: gateView({}, hash), required: { verify: false, polish: false, check: false }, check: result });
        if (!frozen) {
          const g = await passGate(repo, input.id, "check", { passed: r.passed, bodyHash: hash, beforeCommit: () => writeCheck(repo, input.id, { ...result, gate_written: true }) });
          result.commit = g.commit;
        }
        Object.assign(state, { state: "done", check: result });
      } catch (error) {
        Object.assign(state, { state: "failed", error: (signal.aborted ? "校验已中止" : error instanceof DeskError ? String(error.message).replace(/^[a-z_]+: /, "") : humanError(error, "校验失败：读写稿件出错（详情见插件日志）", ctx.log)).slice(0, 2e3) });
      } finally {
        const entry = tasks.get(task);
        if (entry) entry.finishedAt = Date.now();
      }
      if (!signal.aborted) emit(run3, "task.done", { task, state: state.state, doc_id: input.id, error: state.error, kind: "check" });
    })();
    importJobs.add(job);
    job.finally(() => importJobs.delete(job));
    return { task };
  });
  rpc25("doc.diff", async (input) => {
    const repo = repoFor();
    const body = await repo.readBody(input.id);
    const rel = `${repo.relOf(input.id)}/draft.md`.split("\\").join("/");
    const log = (await repo.git(["log", "-n", "200", "--format=%H%x1f%cI%x1f%s", "--", rel])).split("\n").filter(Boolean);
    const versions = [];
    const seen = /* @__PURE__ */ new Set([sha256(body)]);
    for (const line of log) {
      if (versions.length >= 30) break;
      const [commit, at, note] = line.split("");
      let text2;
      try {
        text2 = await repo.git(["show", `${commit}:${rel}`]);
      } catch {
        continue;
      }
      const h = sha256(text2);
      if (seen.has(h)) continue;
      seen.add(h);
      versions.push({ commit, at, note: String(note || "").slice(0, 500), text: text2 });
    }
    const pick = input.from ? versions.find((v) => v.commit.startsWith(input.from)) : versions[0];
    if (input.from && !pick) throw new DeskError("not_found", `找不到旧版 ${String(input.from).slice(0, 12)}（只能选正文有变化的版本）`);
    const list = versions.map(({ text: text2, ...v }) => v);
    if (!pick) return { from: "", from_at: "", from_note: "", to: "working", blocks: [], stats: { changed: 0, added: 0, removed: 0 }, truncated: false, versions: list };
    const d = diffBlocks(pick.text, body);
    return { from: pick.commit, from_at: pick.at, from_note: pick.note, to: "working", blocks: d.blocks.slice(0, 300).map((b) => ({ ...b, before: b.before.slice(0, 2e4), after: b.after.slice(0, 2e4) })), stats: d.stats, truncated: d.blocks.length > 300, versions: list };
  });
  rpc25("verify.sources", async (input) => {
    const repo = repoFor();
    const body = await repo.readBody(input.id);
    const src = await docSources(repo, input.id);
    const m = matchSources(body, src.list);
    return { rows: m.rows.slice(0, 300).map((r) => ({ ...r, quote: r.quote.slice(0, 300), detail: r.detail.slice(0, 300), source_id: r.source_id.slice(0, 20) })), unmatched: m.unmatched.slice(0, 300).map((x) => x.slice(0, 20)), count: src.list.length, ...src.problem ? { problem: src.problem } : {} };
  });
  rpc25("ledger.get", async (input) => {
    const repo = repoFor();
    const l = await readLedger(repo, await repo.readMeta(input.id));
    return { file: l.file, path: join10(repo.root, l.file), items: l.items, exists: l.exists, ...l.problem ? { problem: l.problem } : {} };
  });
  rpc25("ledger.save", async (input) => {
    const repo = repoFor();
    return saveLedger(repo, await repo.readMeta(input.id), input.items, { numberOf: ledgerNumber });
  });
  const opinionsOut = (items, extra = {}) => ({ items: items.map((o, k) => normalizeOpinion(o, k + 1)), ...extra });
  rpc25("opinion.list", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const preset = await presetForDoc(repo, String(raw.preset || BLANK_ID));
    const got = await readOpinions(repo, input.id);
    return { items: got.items, preset: { id: preset.id, name: preset.name }, ...got.problem ? { problem: got.problem } : {} };
  });
  rpc25("opinion.add", async (input) => {
    const before = String(input.before || "").trim();
    const after = String(input.after || "").trim();
    if (!before && !after) throw new DeskError("invalid_input", "原文和领导改后至少填一项");
    if (before && before === after) throw new DeskError("invalid_input", "原文与领导改后一字不差，没有可记的意见");
    const repo = repoFor();
    const out = await updateOpinions(repo, input.id, "领导意见", async (items, meta) => {
      const preset = await presetForDoc(repo, String(meta.preset || BLANK_ID));
      const text2 = ruleCandidate({ before, after, note: input.note });
      const n = items.reduce((m, o) => Math.max(m, Number(String(o.id).replace(/^o/, "")) || 0), 0) + 1;
      const op = normalizeOpinion({ id: `o${n}`, para: input.para || 0, before, after, note: input.note || "", created_at: (/* @__PURE__ */ new Date()).toISOString(), status: "open", candidate: { text: text2, level: "should", check: "model" }, dup: opinionDupes(text2, preset.rules, items, duplicateHints) }, n);
      return [...items, op];
    });
    return opinionsOut(out.items, { commit: out.commit });
  });
  rpc25("opinion.adopt", async (input) => {
    const repo = repoFor();
    const raw = await repo.readMeta(input.id);
    const cur = await readOpinions(repo, input.id);
    if (cur.problem) throw new DeskError("invalid_input", cur.problem);
    const op = cur.items.find((o) => o.id === input.opinion_id);
    if (!op) throw new DeskError("not_found", `意见 ${input.opinion_id} 不存在`);
    if (op.status !== "open") throw new DeskError("invalid_input", `意见 ${op.id} 已${op.status === "adopted" ? "加入文体规则" : "不采纳"}，不能重复处理`);
    const text2 = String(input.text ?? op.candidate.text).trim();
    if (!text2) throw new DeskError("invalid_input", "规则文字不能为空");
    const presetId = String(raw.preset || BLANK_ID);
    await loadPresetLib(repo);
    const added = await appendPresetRule(repo, presetId, { text: text2, level: input.level || op.candidate.level, check: input.check || op.candidate.check });
    const out = await updateOpinions(repo, input.id, `领导意见加入文体规则（${presetId} · ${added.rule_id}）`, (items) => items.map((o) => o.id === op.id ? { ...o, status: "adopted", candidate: { ...o.candidate, text: text2, level: input.level || o.candidate.level, check: input.check || o.candidate.check }, adopted: { preset: presetId, rule_id: added.rule_id, commit: added.commit, at: (/* @__PURE__ */ new Date()).toISOString() } } : o));
    return opinionsOut(out.items, { commit: out.commit, rule_id: added.rule_id, preset_commit: added.commit });
  });
  rpc25("opinion.dismiss", async (input) => {
    const repo = repoFor();
    const out = await updateOpinions(repo, input.id, "领导意见不采纳", (items) => {
      const op = items.find((o) => o.id === input.opinion_id);
      if (!op) throw new DeskError("not_found", `意见 ${input.opinion_id} 不存在`);
      if (op.status !== "open") throw new DeskError("invalid_input", `意见 ${op.id} 已处理过`);
      return items.map((o) => o.id === op.id ? { ...o, status: "dismissed" } : o);
    });
    return opinionsOut(out.items, { commit: out.commit });
  });
  rpc("chat.prepare", async (input, run3) => {
    const agent = input.agent || "hermes";
    const repo = repoFor();
    let { meta } = await repo.get(input.id);
    let created = false;
    let archived = false;
    const out = {};
    let sessionId = meta.agent_sessions[agent] || "";
    if (sessionId && input.reset_session) {
      out.replaced_session_id = sessionId;
      meta = await repo.unbindSession(input.id, sessionId, "模式切换重开会话");
      sessionId = "";
    }
    if (sessionId) {
      const probe = await probeSession(run3, sessionId);
      if (probe.state === "gone") {
        out.replaced_session_id = sessionId;
        meta = await repo.unbindSession(input.id, sessionId);
        sessionId = "";
      } else if (probe.state === "alive") {
        archived = probe.archived || await archiveSession(run3, sessionId, input.id);
      }
    }
    if (!sessionId) {
      const res = await run3.host.sessions.create(sessionCreateInput(meta.title, agent));
      sessionId = res?.session?.id || res?.id || res?.session_id || res?.data?.id;
      if (!sessionId || typeof sessionId !== "string") throw new Error(`宿主未返回会话 ID：${JSON.stringify(res).slice(0, 300)}`);
      created = true;
    }
    if (created || meta.session_id !== sessionId || meta.agent !== agent) meta = await repo.bindSession(input.id, sessionId, agent);
    if (created) archived = await archiveSession(run3, sessionId, input.id);
    const raw = await repo.readMeta(input.id);
    const role = await roleOf(repo, raw, roleForStage(meta.stage));
    const by = normalizeBy(input.by);
    if (by) activeBy.set(input.id, { ...by, agent: by.agent || agent, role: by.role || role.role });
    else if (role.model.model) activeBy.set(input.id, { role: role.role, agent, provider: role.model.provider, model: role.model.model });
    else activeBy.delete(input.id);
    const pack = await contextPack(repo, raw, meta, role, input.context_off || [], { query: input.query || "", record: !input.skip_materials, skip: Boolean(input.skip_materials), signal: ctx.signal, noTools: Boolean(input.no_tools) });
    if (pack.bodyHash) out.body_hash = pack.bodyHash;
    if (pack.noToolsTurn) out.no_tools_turn = pack.noToolsTurn;
    if (pack.recorded?.added) out.sources_recorded = { added: pack.recorded.added, commit: pack.recorded.commit };
    else if (pack.recorded?.problem) out.sources_recorded = { added: 0, commit: "", problem: pack.recorded.problem };
    return { session_id: sessionId, agent, instructions: pack.instructions, created, archived, ...out, role, context_items: pack.items, preset: pack.preset };
  });
  rpc("doc.import_file", async (input, run3) => {
    const buffer = Buffer.from(input.data_base64, "base64");
    if (!buffer.length) throw new DeskError("invalid_input", "原件为空");
    sweepTasks();
    const task = randomBytes(8).toString("hex");
    const state = { task, state: "running", doc_id: "", error: "" };
    tasks.set(task, { state, finishedAt: 0 });
    const title = (input.title || input.name.replace(/\.[^.]+$/, "")).slice(0, 200);
    const signal = importAbort.signal;
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error("导入已中止");
        const markdown = await convertToMarkdown(buffer, input.name, convertOpts(signal));
        if (signal.aborted) throw new Error("导入已中止");
        if (!markdown.trim()) throw new Error("转换结果为空（扫描件或纯图片文档需要先 OCR）");
        const created = await repoFor().create({ title, preset: input.preset, start_mode: "import", import_markdown: markdown, import_name: input.name, origin: buffer });
        touchDoc(repoFor(), created.id);
        Object.assign(state, { state: "done", doc_id: created.id });
      } catch (error) {
        const message = signal.aborted ? "导入已中止" : String(error?.message || error);
        Object.assign(state, { state: "failed", error: message.slice(0, 2e3) });
      } finally {
        const entry = tasks.get(task);
        if (entry) entry.finishedAt = Date.now();
      }
      if (!signal.aborted) emit(run3, "task.done", { task, state: state.state, doc_id: state.doc_id, error: state.error });
    })();
    importJobs.add(job);
    job.finally(() => importJobs.delete(job));
    return { task };
  });
  rpc("export.docx", async (input, run3) => {
    const repo = repoFor();
    const { meta } = await repo.get(input.id);
    sweepTasks();
    const task = randomBytes(8).toString("hex");
    const state = { task, state: "running", doc_id: input.id, error: "", kind: "export" };
    tasks.set(task, { state, finishedAt: 0 });
    const signal = importAbort.signal;
    const job = (async () => {
      try {
        if (signal.aborted) throw new Error("出件已中止");
        const result = await exportDocx(repo, input.id, { preset: input.preset, signal, ...options.pluginRoot ? { pluginRoot: options.pluginRoot } : {}, ...options.python ? { python: options.python } : {}, dataDir, pythonProbe });
        Object.assign(state, { state: "done", export: validateModel(contract, "exportResult", result) });
      } catch (error) {
        const message = signal.aborted ? "出件已中止" : String(error?.message || error);
        Object.assign(state, { state: "failed", error: message.slice(0, 2e3) });
      } finally {
        const entry = tasks.get(task);
        if (entry) entry.finishedAt = Date.now();
      }
      if (!signal.aborted) emit(run3, "task.done", { task, state: state.state, doc_id: state.doc_id, error: state.error, kind: "export" });
    })();
    importJobs.add(job);
    job.finally(() => importJobs.delete(job));
    return { task, stage: meta.stage, draft: !(meta.stage === "frozen" || meta.stage === "archived") };
  });
  rpc("export.notes", (input) => exportNotes(repoFor(), input.id, { signal: importAbort.signal, dataDir, pythonProbe, ...options.pluginRoot ? { pluginRoot: options.pluginRoot } : {}, ...options.python ? { python: options.python } : {} }));
  rpc("export.download", (input) => readExport(repoFor(), input.id, input.name));
  rpc("task.get", (input) => {
    sweepTasks();
    return tasks.get(input.task)?.state || { task: input.task, state: "unknown", doc_id: "", error: "" };
  });
  rpc("env.info", async () => {
    const platform = process.platform;
    const searchPath = options.convertPath;
    const cands = pythonCandidates({ ...pythonProbe, explicit: options.python || "", dataDir });
    const anydocBin = findCommand("anydoc", { searchPath });
    const [probes, anydoc, git] = await Promise.all([
      Promise.all(cands.map((c) => c.path ? probePython(c.path) : Promise.resolve({ ok: false, missing: [], error: "没有这个解释器" }))),
      anydocBin ? runCmd(anydocBin, ["--version"]) : Promise.resolve({ ok: false, out: "error:未安装（可选：内置转换已覆盖 docx/xlsx/pptx/odt/rtf/md/txt/csv）" }),
      runCmd("git", ["--version"])
    ]);
    const tried = cands.map((c, i) => ({ path: c.path, want: c.want, source: c.source, ok: probes[i].ok, missing: probes[i].missing || [], error: probes[i].error || "", version: probes[i].version || "" }));
    const ci = probes.findIndex((p) => p.ok);
    const chosen = ci >= 0 ? { ...probes[ci], source: cands[ci].source } : null;
    const exportPython2 = {
      ok: Boolean(chosen),
      path: chosen?.path || "",
      source: chosen?.source || "",
      version: chosen?.version || "",
      docx: chosen?.docx || "",
      yaml: chosen?.yaml || "",
      candidates: tried.slice(0, 12).map((t) => ({ path: (t.path || t.want || "").slice(0, 500), source: t.source, ok: t.ok, note: (t.ok ? `Python ${t.version}` : t.missing.length ? `缺 ${t.missing.join("、")}` : t.error || "不可用").slice(0, 200) }))
    };
    const converters = converterStatus({ searchPath, platform, pythonHasPdf: probes.some((p) => p.pdf) });
    let fonts = { checked: false, method: "", installed: [], missing: [], note: "没有可用的导出 Python，未检查字体" };
    let fontHint = "";
    const root = options.pluginRoot || findPluginRoot();
    if (chosen && root) {
      const r = await runCmdJson(chosen.path, [join10(root, "scripts", "export", "fonts.py"), "--layout", join10(root, "layout.yaml"), "--json"]);
      if (r.ok) {
        const rows = Array.isArray(r.data.rows) ? r.data.rows : [];
        fonts = r.data.detectable ? { checked: true, method: String(r.data.method || "").slice(0, 200), installed: rows.filter((x) => x.installed).map((x) => String(x.name).slice(0, 80)).slice(0, 20), missing: rows.filter((x) => x.installed === false).map((x) => ({ name: String(x.name).slice(0, 80), ...x.preview ? { preview: String(x.preview).slice(0, 80) } : {} })).slice(0, 20) } : { checked: false, method: "", installed: [], missing: [], note: "本机无法检测字体（没有 fc-list，系统字体目录也读不到）" };
        fontHint = String(r.data.hint || "");
      } else fonts = { checked: false, method: "", installed: [], missing: [], note: `字体检查失败：${r.error}`.slice(0, 300) };
    }
    const hints = [];
    if (!chosen) hints.push(`【导出 Word】没有找到装好 python-docx 与 PyYAML 的 Python 3.9+。
${pythonInstallHint({ platform, dataDir, hasPython: tried.some((t) => t.path && t.version) })}`);
    for (const row of converters) if (!row.ok && row.hint) hints.push(`【${row.formats} 转换】${row.hint}`);
    if (fontHint) hints.push(`【公文字体】缺 ${fonts.missing.map((m) => m.name).join("、")}。${fontHint}`);
    return {
      node: process.version,
      sqlite: await sqliteProbe(),
      python3: (chosen ? `${chosen.path}（Python ${chosen.version}，${chosen.source}）` : `error:没有可用于导出的 Python（已检查：${tried.map(triedText).join("、") || "无"}）`).slice(0, 500),
      python_docx: (chosen ? `ok:python-docx ${chosen.docx}；PyYAML ${chosen.yaml}` : `error:${tried.filter((t) => t.path).map(triedText).join("、") || "没有 Python"}`).slice(0, 500),
      anydoc: anydoc.out,
      git: git.out,
      root: repoFor().root,
      platform,
      export_python: exportPython2,
      converters: converters.map((r) => ({ formats: r.formats, via: r.via, ok: r.ok })),
      fonts,
      ...hints.length ? { install_hint: hints.join("\n\n").slice(0, 4e3) } : {}
    };
  });
  const tool = (name, readOnly, execute) => {
    const def = contract.tools[name];
    ctx.extensions.tools.register({
      name,
      readOnly,
      description: def.description,
      inputSchema: contract.models[def.input],
      execute: sniffTool(async (input, run3) => {
        ctx.log?.info?.(`tool ${name} doc=${String(input?.doc_id || "").slice(0, 120)} caller=${JSON.stringify(caller(run3))}`);
        try {
          validateModel(contract, def.input, input);
        } catch (error) {
          return { ok: false, content: `参数不合法：${error.message}`, error: "invalid_input" };
        }
        return validateModel(contract, def.output, await execute(input, run3));
      })
    });
  };
  const caller = (run3) => {
    const id = run3?.identity || {};
    const out = {};
    for (const key of ["sessionId", "runId", "runtime", "surface"]) if (typeof id[key] === "string") out[key] = id[key];
    return out;
  };
  const checkBinding = (meta, run3, verifySession = "") => {
    const sid = run3?.identity?.sessionId;
    if (sid && verifySession && sid === verifySession) return null;
    if (sid && meta.session_id && sid !== meta.session_id) return { ok: false, content: `本稿绑定的会话是 ${meta.session_id}，调用会话 ${sid} 不一致，拒绝执行。`, error: "session_mismatch", data: { caller: caller(run3) } };
    return null;
  };
  tool(TOOL_NAMES.get, true, async (input, run3) => {
    const doc = await repoFor().get(input.doc_id);
    const mismatch = checkBinding(doc.meta, run3, String((await repoFor().readMeta(input.doc_id)).verify_session_id || ""));
    if (mismatch) return mismatch;
    const pending = doc.pending_changes.reduce((n, r) => n + r.items.filter((i) => i.status === "pending").length, 0);
    const text2 = [
      `稿件：${doc.meta.title}（${doc.meta.id}）`,
      `阶段：${doc.meta.stage}`,
      `body_hash：${doc.body_hash}`,
      `待处理修改：${pending} 条`,
      "",
      doc.body.trim() ? numbered(doc.body) : "（正文为空：请用 quote 为空字符串的修改在文末追加初稿）"
    ].join("\n");
    return { ok: true, content: text2, data: { doc_id: doc.meta.id, stage: doc.meta.stage, body_hash: doc.body_hash, pending, caller: caller(run3) } };
  });
  const gatedPropose = async (repo, docId, meta, { base_hash, items, model = "", via = "" }) => {
    const roleId = roleForStage(meta.stage);
    if (PROPOSE_STAGES.includes(meta.stage)) {
      const role = await roleOf(repo, await repo.readMeta(docId), roleId);
      if (role.permission !== "propose") return { error: "role_forbidden", message: `${REFUSAL_MARK.role}当前角色「${role.label}」在模型分工里是只读，不提交修改。要改稿，请在设置页「模型分工」把它的权限改成「可提修改」。`, role: role.role, permission: role.permission };
    }
    const active = activeBy.get(docId);
    const byModel = active ? { ...active, role: active.role || roleId } : model ? { role: roleId, agent: meta.agent, provider: "", model } : null;
    const label2 = byModel?.model || model || "";
    const guard = await polishGuardFor(repo, meta.stage);
    return repo.propose(docId, { base_hash, items, by: label2 ? `assistant:${label2}` : "assistant", byModel, guard, ...via ? { via } : {} });
  };
  tool(TOOL_NAMES.propose, false, async (input, run3) => {
    const repo = repoFor();
    const { meta } = await repo.get(input.doc_id);
    const verifySid = String((await repo.readMeta(input.doc_id)).verify_session_id || "");
    if (verifySid && run3?.identity?.sessionId === verifySid) return { ok: false, content: `${REFUSAL_MARK.verify}这是本稿的独立核实会话：核实只出问题清单、不改稿。`, error: "stage_forbidden", data: { stage: meta.stage, caller: caller(run3) } };
    const mismatch = checkBinding(meta, run3);
    if (mismatch) return mismatch;
    if (!input.items.length) return { ok: false, content: "没有收到任何修改条目，未提交。", error: "invalid_input" };
    const result = await gatedPropose(repo, input.doc_id, meta, { base_hash: input.base_hash, items: input.items, model: input.model || "" });
    if (result.error === "role_forbidden") return { ok: false, content: result.message, error: "role_forbidden", data: { role: result.role, permission: result.permission, caller: caller(run3) } };
    if (result.error) {
      const data = { caller: caller(run3) };
      if (result.stage) data.stage = result.stage;
      if (result.error === "stage_forbidden" && ["frozen", "archived"].includes(result.stage)) data.next = "fork";
      if (result.body_hash) data.body_hash = result.body_hash;
      if (result.problems) data.problems = result.problems;
      return { ok: false, content: result.message, error: result.error, data };
    }
    emit(run3, "changes.added", { doc_id: input.doc_id, round: result.round, count: result.count });
    const blocked = result.blocked || [];
    const note = blocked.length ? `其中 ${blocked.length} 条被自动校验拦截、不会写入正文：${blocked.map((b) => `${b.id}（第 ${b.para} 段，${b.reason}）`).join("；")}。` : "";
    return { ok: true, content: `已提交第 ${result.round} 轮修改，共 ${result.count} 条，等待用户在修改条上逐条接受或拒绝。正文尚未改变。${note}`, data: { round: result.round, count: result.count, blocked: blocked.length, caller: caller(run3) } };
  });
  tool(TOOL_NAMES.review, false, async (input, run3) => {
    const repo = repoFor();
    const byModel = verifyBy.get(input.doc_id) || (input.model ? { role: "verify", agent: "", provider: "", model: input.model } : null);
    const r = await submitReview(repo, input.doc_id, { base_hash: input.base_hash, issues: input.issues, summary: input.summary || "", sessionId: run3?.identity?.sessionId || "", by: byModel, token: input.verify_token });
    if (r.error) return { ok: false, content: r.message, error: r.error, data: { caller: caller(run3), ...r.body_hash ? { body_hash: r.body_hash } : {} } };
    emit(run3, "review.updated", { doc_id: input.doc_id, round: r.round, count: r.count });
    return { ok: true, content: `已提交第 ${r.round} 份核实清单，共 ${r.count} 条问题，用户会在写作台「核实」里逐条处理。正文没有改动。`, data: { round: r.round, count: r.count, caller: caller(run3) } };
  });
  tool(TOOL_NAMES.search, true, async (input) => {
    const repo = repoFor();
    let hits;
    try {
      const idx = docIndexFor(repo);
      await repo.ensure();
      await idx.sync(repo, { signal: importAbort.signal });
      hits = (await idx.search(input.query, { limit: Math.min(input.limit || 10, DOC_SEARCH_MAX) })).hits.map((h) => ({ doc_id: h.doc_id, title: h.title, para: h.para, stage: h.stage, snippet: h.snippet }));
    } catch (error) {
      ctx.log?.warn?.(`稿库索引检索失败，改为逐篇查找：${String(error?.message || error).slice(0, 300)}`);
      hits = await repo.search(input.query, input.limit || 10);
    }
    if (!hits.length) return { ok: true, content: `没有找到「${input.query}」。`, data: { hits: [] } };
    return { ok: true, content: hits.map((h, i) => `${i + 1}. 《${h.title}》(${h.doc_id})${h.para ? ` 第 ${h.para} 段` : ""}：…${h.snippet}…`).join("\n"), data: { hits } };
  });
}
export {
  ATTACHMENT_RULE,
  DRAFT_FORMAT_RULE,
  HOST_BOOKKEEPING_TOOLS,
  NO_TOOLS_CUT_NOTE,
  NO_TOOLS_HEAD_LIMITS,
  NO_TOOLS_LEAD,
  NO_TOOLS_PACK_ROOM,
  REWRITE_AGENT,
  TASK_TTL_MS,
  apply,
  chatInstructions,
  contract,
  imageRule,
  noToolsBody,
  noToolsInstructions,
  sessionCreateInput
};
