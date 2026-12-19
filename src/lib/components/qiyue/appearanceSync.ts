/**
 * 账号切换 / 退出登录时同步外观偏好。
 *
 * 在 Appearance 组件外单独建立模块级订阅：即使首页和文档导航处的组件都未挂载，
 * 用户切换或退出后根属性也会立即回到新用户（或 guest）的偏好，不残留上一位用户的纸张。
 */
import { user } from '$lib/stores';
import { appearanceHub } from './appearance';

let unsubscribe: (() => void) | null = null;

/** 幂等启动；返回停止函数（主要用于单测清理）。 */
export function startAppearanceUserSync(): () => void {
	if (!unsubscribe) {
		unsubscribe = user.subscribe((current) => {
			appearanceHub.setUser(current?.id);
		});
	}
	return () => {
		if (!unsubscribe) return;
		const stop = unsubscribe;
		unsubscribe = null;
		stop();
	};
}

startAppearanceUserSync();
