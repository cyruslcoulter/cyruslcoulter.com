// Material.clone() drops onBeforeCompile, so shader patches (hex-tiling, wear) are
// registered here and re-applied to clones: Office 2 clones Office 1's materials.
const registry = new WeakMap();

export function register(material, reapply) {
    if (!registry.has(material)) registry.set(material, []);
    registry.get(material).push(reapply);
}

/** Clone a material and re-apply every registered shader patch to the copy. */
export function clonePatched(material) {
    const copy = material.clone();
    for (const fn of registry.get(material) ?? []) fn(copy);
    return copy;
}
