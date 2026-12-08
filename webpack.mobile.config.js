const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

module.exports = (_env, argv) => {
  const isDev = argv && argv.mode === 'development';

  return {
    devtool: isDev ? 'cheap-module-source-map' : false,
    entry: {
      mobile: './src/mobile/index.tsx'
    },
    output: {
      path: path.resolve(__dirname, 'mobile-dist'),
      filename: '[name].js',
      clean: true
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: {
            loader: 'ts-loader',
            options: {
              compilerOptions: { noEmit: false },
              onlyCompileBundledFiles: true
            }
          },
          exclude: /node_modules/
        },
        {
          test: /\.css$/,
          use: ['style-loader', 'css-loader']
        }
      ]
    },
    resolve: {
      extensions: ['.tsx', '.ts', '.js'],
      alias: {
        '@common': path.resolve(__dirname, 'src/common'),
        '@content': path.resolve(__dirname, 'src/content'),
        '@background': path.resolve(__dirname, 'src/background'),
        '@popup': path.resolve(__dirname, 'src/popup')
      }
    },
    plugins: [
      new HtmlWebpackPlugin({
        template: './public/mobile/index.html',
        filename: 'index.html',
        chunks: ['mobile']
      }),
      new CopyWebpackPlugin({
        patterns: [
          { from: 'public/mobile/manifest.webmanifest', to: 'manifest.webmanifest' },
          { from: 'public/mobile/sw.js', to: 'sw.js' },
          { from: 'public/mobile/icons', to: 'icons' }
        ]
      })
    ]
  };
};
