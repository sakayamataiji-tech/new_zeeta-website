import { createApp } from './server';
import { config } from './config';

const app = createApp();

app.listen(config.port, () => {
  console.log(`✅ Zeeta Mail Sender が起動しました: http://localhost:${config.port}`);
  if (!config.admin.pass) {
    console.warn('⚠️  ADMIN_PASS が未設定のため、管理画面は認証なしで公開されています。');
  }
});
