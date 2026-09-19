import analyze from './analyze';
import channel from './channel';
import history from './history';
import iptv from './iptv';
import ktv from './ktv';
import ktvScore from './ktvScore';
import media from './media';
import plugin from './plugin';
import setting from './setting';
import site from './site';
import star from './star';
import subscribe from './subscribe';

interface ICrudService {
  analyze: typeof analyze;
  channel: typeof channel;
  history: typeof history;
  iptv: typeof iptv;
  ktv: typeof ktv;
  ktvScore: typeof ktvScore;
  media: typeof media;
  plugin: typeof plugin;
  setting: typeof setting;
  site: typeof site;
  star: typeof star;
  subscribe: typeof subscribe;
}

const crudService: ICrudService = {
  analyze,
  channel,
  history,
  iptv,
  ktv,
  ktvScore,
  media,
  plugin,
  setting,
  site,
  star,
  subscribe,
};

export default crudService;
