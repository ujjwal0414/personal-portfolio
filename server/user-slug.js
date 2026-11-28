// The unique MongoDB slug index decides who owns a URL, including during
// simultaneous signups. Only slug collisions should try another URL.
export async function createUserWithUniqueSlug(User, data) {
  const base = data.slug;
  for (let number = 1; ; number += 1) {
    const suffix = number === 1 ? '' : `-${number}`;
    const slug = `${base.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (await User.exists({ slug })) continue;
    try {
      return await User.create({ ...data, slug });
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.slug || error.keyPattern?.email) throw error;
    }
  }
}
