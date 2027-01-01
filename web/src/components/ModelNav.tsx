import { ControlOutlined } from '@ant-design/icons';
import './ModelNav.css';

export default function ModelNav(){
  return <nav className="model-nav" aria-label="底部导航">
    <a href="/admin/models?view=history"><ControlOutlined/>模型管理</a>
    <a href="/admin/models?view=history&tab=inbox">飞书转化</a>
    <a href="/admin/vt?view=history">VT 用量</a>
  </nav>;
}
