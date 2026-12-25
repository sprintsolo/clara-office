/** Stands in for Node's network modules and undici. jsdom subclasses and calls some of them when it loads. */
module.exports = new Proxy({}, { get: () => function off() {} })
